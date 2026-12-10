// Arquivos do vps-heavy que o Orca lê e escreve: native.json (brake), priorities.json e brake-state.json.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { JobRecord, SchedulerSettings } from '../../shared/job-scheduler/job-scheduler-types'

export const BRAKE_STATE_MAX_AGE_MS = 60_000

export type BrakeState = { enabled: boolean; over: boolean; paused: { pid: number }[] }

export function vpsHeavyConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.HEAVY_STATE_DIR
    ? path.join(env.HEAVY_STATE_DIR, 'config')
    : path.join(os.homedir(), '.config', 'vps-heavy')
}

async function readJson(file: string): Promise<Record<string, unknown>> {
  try {
    const raw: unknown = JSON.parse(await readFile(file, 'utf8'))
    return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
      ? Object.fromEntries(Object.entries(raw))
      : {}
  } catch {
    return {}
  }
}

async function writeJson(file: string, data: unknown): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  await writeFile(tmp, JSON.stringify(data, null, 1))
  await rename(tmp, file)
}

/**
 * Freio barrando admissões agora: null = solto; número = mínimo de jobs que ainda passam
 * (o script só dá mínimo quando o freio é só de CPU; 0 nos outros casos). Estado velho não vale.
 */
export async function readBrakeFloor(dir: string, nowMs = Date.now()): Promise<number | null> {
  const state = await readJson(path.join(dir, 'brake-state.json'))
  const over =
    state.enabled === true &&
    state.over === true &&
    typeof state.ts === 'number' &&
    nowMs - state.ts * 1000 < BRAKE_STATE_MAX_AGE_MS
  return over ? (typeof state.floor === 'number' ? state.floor : 0) : null
}

export async function readBrakeOver(dir: string, nowMs = Date.now()): Promise<boolean> {
  return (await readBrakeFloor(dir, nowMs)) !== null
}

/** Projetos com prioridade que ainda não venceram (nome → validade em epoch s, ou null). */
export async function readProjectPriorities(
  dir: string,
  nowMs = Date.now()
): Promise<Map<string, number | null>> {
  const projects = (await readJson(path.join(dir, 'priorities.json'))).projects
  const out = new Map<string, number | null>()
  if (typeof projects === 'object' && projects !== null) {
    for (const [name, value] of Object.entries(projects)) {
      const until =
        typeof value === 'object' &&
        value !== null &&
        'until' in value &&
        typeof value.until === 'number'
          ? value.until
          : null
      if (until === null || until * 1000 > nowMs) {
        out.set(name, until)
      }
    }
  }
  return out
}

/** Aplica ao arquivo só o que o painel mudou (add/remove), preservando validades e edições da CLI. */
export async function mirrorProjectPriorities(
  dir: string,
  before: string[],
  after: string[]
): Promise<void> {
  const added = after.filter((name) => !before.includes(name))
  const removed = before.filter((name) => !after.includes(name))
  if (added.length === 0 && removed.length === 0) {
    return
  }
  const file = path.join(dir, 'priorities.json')
  const data = await readJson(file)
  const projects: Record<string, unknown> =
    typeof data.projects === 'object' && data.projects !== null ? { ...data.projects } : {}
  for (const name of added) {
    projects[name] ??= { until: null }
  }
  for (const name of removed) {
    delete projects[name]
  }
  await writeJson(file, { ...data, projects })
}

/** Campo do painel → chave do `brake` em native.json. */
const BRAKE_KEYS = [
  ['brakeEnabled', 'enabled'],
  ['brakeCpuPsi', 'cpuPsiHigh'],
  ['brakeCpuPsiLow', 'cpuPsiLow'],
  ['brakeBandReleaseS', 'bandReleaseS'],
  ['brakeGuaranteeJobs', 'guaranteeJobs'],
  ['brakeCpuSoft', 'cpuSoft'],
  ['brakeStallLatMs', 'stallLatMs'],
  ['brakeStallPauseTests', 'stallPauseTests'],
  ['brakeStallHalfLifeH', 'stallHalfLifeH'],
  ['brakeStallSlackMB', 'stallSlackMB'],
  ['brakeStallMemFull', 'stallMemFull'],
  ['brakeStallIoFull', 'stallIoFull'],
  ['brakeStallSustainS', 'stallSustainS'],
  ['brakeKnownSamples', 'knownSamples'],
  ['brakeStallMaxWaitS', 'stallMaxWaitS'],
  ['brakeMaxPauseS', 'maxPauseS'],
  ['brakeFreeMemMB', 'freeMemMB']
] as const

/** Grava em native.json (chave `brake`) só os campos que o painel mudou. */
export async function mirrorBrakeSettings(
  dir: string,
  before: SchedulerSettings,
  after: SchedulerSettings
): Promise<void> {
  const changed = BRAKE_KEYS.filter(([field]) => before[field] !== after[field])
  if (changed.length === 0) {
    return
  }
  const file = path.join(dir, 'native.json')
  const data = await readJson(file)
  const brake: Record<string, unknown> =
    typeof data.brake === 'object' && data.brake !== null ? { ...data.brake } : {}
  for (const [field, scriptKey] of changed) {
    brake[scriptKey] = after[field]
  }
  await writeJson(file, { ...data, brake })
}

/** Com o freio ativo ninguém novo entra: o teto vira o que já roda. */
export const capWhileBraking = (slots: number, running: number): number => Math.min(slots, running)

const PROJECT_PRIORITY_BOOST = 1000

/** Job de projeto com prioridade passa à frente na espera, também o que já espera. */
export function withProjectPriority(
  record: JobRecord,
  projects: Map<string, number | null>
): JobRecord {
  return projects.has(record.signature.repo)
    ? {
        ...record,
        priority: record.priority + PROJECT_PRIORITY_BOOST,
        projectPriority: record.signature.repo
      }
    : record
}

/** O painel grava no native.json/priorities.json só o que mudou desde a leitura anterior. */
export function createPanelSync(): {
  sync: (dir: string, now: SchedulerSettings) => Promise<void>
} {
  let before: SchedulerSettings | null = null
  return {
    sync: async (dir, now) => {
      const prev = before
      before = now
      if (!prev || prev === now) {
        return
      }
      await mirrorBrakeSettings(dir, prev, now).catch(() => undefined)
      await mirrorProjectPriorities(dir, prev.projectPriorities, now.projectPriorities).catch(
        () => undefined
      )
    }
  }
}

const panelSync = createPanelSync()

/** Painel espelhado, prioridades de projeto aplicadas e estado do freio, lidos a cada plano. */
export async function planInputs(
  settings: SchedulerSettings,
  nowMs: number,
  native: JobRecord[],
  external: JobRecord[]
): Promise<{ records: JobRecord[]; brakeFloor: number | null }> {
  const dir = vpsHeavyConfigDir()
  await panelSync.sync(dir, settings)
  const projects = await readProjectPriorities(dir, nowMs)
  return {
    records: [...native.map((record) => withProjectPriority(record, projects)), ...external],
    brakeFloor: await readBrakeFloor(dir, nowMs)
  }
}
