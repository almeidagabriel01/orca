// Arquivos do vps-heavy que o Orca lê e escreve: native.json (brake), priorities.json e brake-state.json.
import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { JobRecord, SchedulerSettings } from '../../shared/job-scheduler/job-scheduler-types'
import {
  coerceParamValue,
  effectiveParams,
  overlayPanelSettings,
  PARAMS_BY_PATH,
  VPS_HEAVY_PARAMS,
  type ParamHost,
  type ParamValue
} from '../../shared/job-scheduler/vps-heavy-params'
import { overlayAutoMax } from '../../shared/job-scheduler/vps-heavy-auto-max'

export type BrakeState = { enabled: boolean; over: boolean; paused: { pid: number }[] }

export function vpsHeavyConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.HEAVY_STATE_DIR
    ? path.join(env.HEAVY_STATE_DIR, 'config')
    : path.join(os.homedir(), '.config', 'vps-heavy')
}

async function readJson(file: string, forWrite = false): Promise<Record<string, unknown>> {
  try {
    const raw: unknown = JSON.parse(await readFile(file, 'utf8'))
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new Error('invalid_config')
    }
    return Object.fromEntries(Object.entries(raw))
  } catch (error) {
    if (forWrite && !(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
      throw error
    }
    return {}
  }
}

async function writeJson(file: string, data: unknown): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  await writeFile(tmp, JSON.stringify(data, null, 1))
  await rename(tmp, file)
}

/** Chaves do `brake` em native.json que o Orca lê; padrões iguais aos do script (BRAKE_DEF). */
const BRAKE_READ_DEFAULTS = {
  stateMaxAgeS: 60,
  memPsiLow: 3,
  ioPsiLow: 15,
  ioSomeHigh: 90,
  stallLatMs: 1500,
  freeMemOkMB: 2000,
  swapIoHigh: 300,
  swapPctMin: 25
}

export type BrakeReading = {
  over: boolean
  cpuOnly: boolean
  /** Freio por carga de fora da fila (o script deixa 1 job entrar se nada pesado roda). */
  outside: boolean
  /** Memória, IO, latência ou swap perto do limiar do script; undefined = sem estado fresco. */
  pressure: boolean | undefined
}

/** Número em `obj[key]`, ou o padrão quando falta ou não é número. */
function numberAt(obj: unknown, key: string, fallback: number): number {
  const value: unknown = typeof obj === 'object' && obj !== null ? Reflect.get(obj, key) : undefined
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

/** Estado do freio que o script gravou; velho (passou de `brake.stateMaxAgeS`) não vale. */
export async function readBrake(dir: string, nowMs = Date.now()): Promise<BrakeReading> {
  const brake = (await readJson(path.join(dir, 'native.json'))).brake
  const conf = (key: keyof typeof BRAKE_READ_DEFAULTS): number =>
    numberAt(brake, key, BRAKE_READ_DEFAULTS[key])
  const state = await readJson(path.join(dir, 'brake-state.json'))
  if (
    (typeof brake === 'object' && brake && 'enabled' in brake && brake.enabled === false) ||
    typeof state.ts !== 'number' ||
    nowMs - state.ts * 1000 >= conf('stateMaxAgeS') * 1000
  ) {
    return { over: false, cpuOnly: false, outside: false, pressure: undefined }
  }
  const over = state.enabled === true && state.over === true
  const { signals } = state
  const sig = (key: string, fallback = 0): number => numberAt(signals, key, fallback)
  const pressure =
    typeof signals === 'object' && signals !== null
      ? sig('mem') >= conf('memPsiLow') ||
        sig('memFull') >= conf('memPsiLow') / 2 ||
        sig('io') >= conf('ioPsiLow') ||
        sig('ioSome') >= conf('ioSomeHigh') / 2 ||
        sig('latMs') >= conf('stallLatMs') / 2 ||
        sig('availMB', Infinity) < conf('freeMemOkMB') ||
        // Como o script: swap só conta com o swap usado acima de `swapPctMin`.
        (sig('swapPct') >= conf('swapPctMin') ? sig('swapIO') : 0) >= conf('swapIoHigh') / 4
      : undefined
  return {
    over,
    cpuOnly: over && state.cpuOnly === true,
    outside: over && state.outside === true,
    pressure
  }
}

/**
 * Piso do freio para o Orca: null = não limita; 0 = só o que já roda (a fila causou); 1 = carga de fora,
 * entra até 1 job se nada pesado roda (o piso do script). Freio só de CPU não limita: o script decide
 * quem passa (o lease barrado lá não conta aqui).
 */
export async function readBrakeFloor(dir: string, nowMs = Date.now()): Promise<number | null> {
  const { over, cpuOnly, outside } = await readBrake(dir, nowMs)
  if (!over || cpuOnly) {
    return null
  }
  return outside ? 1 : 0
}

export async function readBrakeOver(dir: string, nowMs = Date.now()): Promise<boolean> {
  return (await readBrake(dir, nowMs)).over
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
  const data = await readJson(file, true)
  const projects = new Map<string, unknown>(
    typeof data.projects === 'object' && data.projects !== null ? Object.entries(data.projects) : []
  )
  for (const name of added) {
    if (!projects.has(name)) {
      projects.set(name, { until: null })
    }
  }
  for (const name of removed) {
    projects.delete(name)
  }
  await writeJson(file, { ...data, projects: Object.fromEntries(projects) })
}

/** Parâmetros do painel que o Orca espelha em native.json (linhas da tabela com `panel`). */
const MIRRORED = VPS_HEAVY_PARAMS.flatMap((def) =>
  def.panel ? [{ def, field: def.panel.field, scale: def.panel.scale ?? 1 }] : []
)

let nativeWrites: Promise<unknown> = Promise.resolve()

/**
 * Grava em native.json só os caminhos da tabela (`brake.x`, `tune.x` ou chave de topo); `null` apaga a chave.
 * Valida tudo antes de gravar. Uma fila só: o espelho e o painel nunca se atropelam.
 */
export function patchNative(dir: string, patch: Record<string, unknown>): Promise<void> {
  const run = nativeWrites.then(async () => {
    const entries = Object.entries(patch).map(([key, raw]) => {
      const def = PARAMS_BY_PATH.get(key)
      // `null` apaga a chave de qualquer linha da tabela: o script volta ao padrão dele.
      const value = !def ? undefined : raw === null ? null : coerceParamValue(def, raw)
      if (value === undefined) {
        throw new Error(`invalid_param:${key}`)
      }
      return [key, value] as const
    })
    if (entries.length === 0) {
      return
    }
    const file = path.join(dir, 'native.json')
    // Arquivo novo liga a fila do Orca no script; o painel só ajusta, nunca liga.
    const fresh = await access(file).then(
      () => false,
      () => true
    )
    const data: Record<string, unknown> = fresh
      ? { nativeQueue: false }
      : await readJson(file, true)
    for (const [key, value] of entries) {
      const [head, name] = key.includes('.') ? key.split('.') : [null, key]
      const scope: Record<string, unknown> =
        head === null
          ? data
          : typeof data[head] === 'object' && data[head] !== null && !Array.isArray(data[head])
            ? { ...data[head] }
            : {}
      if (value === null) {
        delete scope[name]
      } else {
        scope[name] = value
      }
      if (head !== null) {
        data[head] = scope
      }
    }
    await writeJson(file, data)
  })
  nativeWrites = run.catch(() => undefined)
  return run
}

/** O que vale em cada parâmetro da tabela neste host: o do native.json, senão o padrão. */
export async function readParams(
  dir: string,
  host: ParamHost = { platform: process.platform, cpus: os.cpus().length }
): Promise<Record<string, ParamValue>> {
  return effectiveParams(await readJson(path.join(dir, 'native.json')), host)
}

/** Grava em native.json só os campos do painel que mudaram, no caminho e na unidade do script. */
export async function mirrorBrakeSettings(
  dir: string,
  before: SchedulerSettings,
  after: SchedulerSettings
): Promise<void> {
  const patch: Record<string, unknown> = {}
  for (const { def, field, scale } of MIRRORED) {
    if (before[field] !== after[field]) {
      const value = after[field]
      patch[def.path] = typeof value === 'number' ? value / scale : value
    }
  }
  await patchNative(dir, patch)
}

/** Com o freio (não só de CPU) ativo o teto vira o que já roda, ou o piso do freio. */
export const capWhileBraking = (slots: number, running: number): number => Math.min(slots, running)

/** Padrão de `projectBoost` em native.json. */
const PROJECT_PRIORITY_BOOST = 1000

/** Job de projeto com prioridade passa à frente na espera, também o que já espera. */
export function withProjectPriority(
  record: JobRecord,
  projects: Map<string, number | null>,
  boost = PROJECT_PRIORITY_BOOST
): JobRecord {
  return projects.has(record.signature.repo)
    ? {
        ...record,
        priority: record.priority + boost,
        projectPriority: record.signature.repo
      }
    : record
}

/** O painel grava no native.json/priorities.json só o que mudou desde a leitura anterior. */
export function createPanelSync(): {
  sync: (dir: string, now: SchedulerSettings) => Promise<void>
} {
  let before: SchedulerSettings | null = null
  let pending = Promise.resolve()
  return {
    sync: (dir, now) => {
      pending = pending
        .then(async () => {
          const prev = before
          if (prev && prev !== now) {
            await mirrorBrakeSettings(dir, prev, now)
            await mirrorProjectPriorities(dir, prev.projectPriorities, now.projectPriorities)
          } else if (!prev && now.projectPriorities.length) {
            await mirrorProjectPriorities(dir, [], now.projectPriorities)
          }
          before = now
        })
        .catch(() => undefined)
      return pending
    }
  }
}

const panelSync = createPanelSync()

/** Painel espelhado, prioridades de projeto aplicadas e estado do freio, lidos a cada plano. */
export async function planInputs(
  settings: SchedulerSettings,
  nowMs: number,
  native: JobRecord[],
  external: JobRecord[],
  maxJobsFile?: string
): Promise<{ records: JobRecord[]; brakeFloor: number | null; settings: SchedulerSettings }> {
  const dir = maxJobsFile ? path.dirname(maxJobsFile) : vpsHeavyConfigDir()
  if (dir === vpsHeavyConfigDir()) {
    await panelSync.sync(dir, settings)
  }
  const [projects, params, brakeFloor, slotsText] = await Promise.all([
    readProjectPriorities(dir, nowMs),
    readParams(dir),
    readBrakeFloor(dir, nowMs),
    readFile(path.join(dir, 'max-jobs'), 'utf8').catch(() => '')
  ])
  const boost = numberAt(params, 'projectBoost', PROJECT_PRIORITY_BOOST)
  // Mínimo, máximo, limiares e reserva da VPS vêm do native.json também para o `orca queue run`.
  const effective = overlayAutoMax(overlayPanelSettings(settings, params), params)
  // O teto de `vps-heavy slots` vale para todo job da VPS, com lease ou não (sem arquivo: 9, como o script).
  const slots = /^[1-9]$/.test(slotsText.trim()) ? Number(slotsText.trim()) : 9
  const ceiling = Math.min(effective.concurrencyCeiling.vps, slots)
  effective.concurrencyCeiling = { ...effective.concurrencyCeiling, vps: ceiling }
  effective.concurrencyFloor = {
    ...effective.concurrencyFloor,
    vps: Math.min(effective.concurrencyFloor.vps, ceiling)
  }
  effective.estimateTuning = {
    memPct: numberAt(params, 'tune.memPct', 0.5),
    memFactor: numberAt(params, 'tune.memFactor', 1),
    tailPct: numberAt(params, 'tune.tailPct', 0.9),
    tailFactor: numberAt(params, 'tune.tailFactor', 2)
  }
  if (typeof params['tune.tailRx'] === 'string') {
    effective.estimateTailRx = params['tune.tailRx']
  }
  effective.macWhenVpsFull = params.macWhenVpsFull !== false
  if (params['brake.shortBypass'] === false) {
    effective.shortLaneSlots = 0
  }
  return {
    records: [...native, ...external].map((record) => withProjectPriority(record, projects, boost)),
    settings: effective,
    brakeFloor
  }
}
