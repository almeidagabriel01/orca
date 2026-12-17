// Máximo de jobs para as vagas do vps-heavy: sobe e desce sozinho até o teto de `vps-heavy slots`.
// Tudo editável em `native.json`, ao lado do `max-jobs`, e vale na hora. O script confere cada vaga
// (memória inclusive), então o ajuste daqui nunca passa da capacidade.
import { appendFile, readFile, rename, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type {
  HostCapacity,
  JobRecord,
  SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
import type { QueueJob } from '../../shared/job-scheduler/queue-job-types'
import type { ConcurrencyLimits } from './job-concurrency'
import type { JobHistoryStore } from './job-history-store'
import { readBrake } from './vps-heavy-brake-state'
import { capWhileBraking } from './vps-heavy-config'
import { readComputed } from './vps-heavy-computed'

export type LeaseTuning = {
  autoMax: boolean
  minJobs: number
  /** Teto do ajuste; o de `vps-heavy slots` sempre vale também. */
  maxJobs: number
  cpuLow: number
  cpuHigh: number
  raiseS: number
  lowerS: number
  reserveMB: number | null
  /** automax.jsonl: acima deste tamanho fica só com as últimas `automaxLogLines` linhas. */
  automaxLogMB: number
  automaxLogLines: number
}

export const DEFAULT_LEASE_TUNING: LeaseTuning = {
  autoMax: true,
  // Piso pela máquina: CPU cheia por trabalho de fora derrubava o máximo para 2 e ele não voltava.
  minJobs: Math.max(2, Math.round(os.cpus().length * 0.6)),
  maxJobs: 999,
  cpuLow: 0.9,
  cpuHigh: 0.98,
  raiseS: 60,
  lowerS: 30,
  reserveMB: null,
  automaxLogMB: 1,
  automaxLogLines: 2000
}

async function readText(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8')
  } catch {
    return null
  }
}

function parseTuning(text: string | null, minJobs: unknown): LeaseTuning {
  const tuning = { ...DEFAULT_LEASE_TUNING }
  if (typeof minJobs === 'number') {
    tuning.minJobs = minJobs
  }
  try {
    const raw: unknown = JSON.parse(text ?? '{}')
    if (typeof raw !== 'object' || raw === null) {
      return tuning
    }
    for (const [key, value] of Object.entries(raw)) {
      if (key === 'autoMax' && typeof value === 'boolean') {
        tuning.autoMax = value
      } else if (
        key !== 'autoMax' &&
        Object.hasOwn(tuning, key) &&
        typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= 0
      ) {
        Object.assign(tuning, { [key]: value })
      }
    }
  } catch {
    // Arquivo inválido: padrões.
  }
  return tuning
}

/** Fração da CPU ocupada de verdade; o loadavg conta quem espera disco e derrubaria o máximo. */
export function createCpuBusyMeter(minWindowMs = 2000): () => number | null {
  const read = (): { busy: number; total: number; at: number } => {
    let busy = 0
    let total = 0
    for (const { times } of os.cpus()) {
      const used = times.user + times.nice + times.sys + times.irq
      busy += used
      total += used + times.idle
    }
    return { busy, total, at: Date.now() }
  }
  let previous = read()
  let value: number | null = null
  return () => {
    const next = read()
    if (next.at - previous.at >= minWindowMs && next.total > previous.total) {
      value = (next.busy - previous.busy) / (next.total - previous.total)
      previous = next
    }
    return value
  }
}

export type LeasePlanning = {
  vpsCap: HostCapacity
  planning: SchedulerSettings
  /** Vagas fora do teto (faixa rápida, exclusivo, medição). */
  own: Set<string>
  /** Pasta de config do vps-heavy quando o ajuste automático vale; false = não vale. */
  auto: string | false
  tuning: LeaseTuning
}

export async function leasePlanning(
  cap: HostCapacity,
  settings: SchedulerSettings,
  active: QueueJob[],
  cpuBusy: () => number | null,
  brakeFloor: number | null = null,
  /**
   * light: vagas que o script ainda barra ou de job ocioso; não pesam no máximo.
   * scriptRunning: jobs pesados do script rodando fora desta fila (contam no piso do freio).
   */
  {
    light = new Set<string>(),
    nowMs = Date.now(),
    scriptRunning = 0
  }: { light?: Set<string>; nowMs?: number; scriptRunning?: number } = {}
): Promise<LeasePlanning> {
  const leases = active.flatMap((j) => (j.lease ? [j.lease] : []))
  const own = new Set(
    active
      .filter(
        (j) =>
          j.status === 'running' &&
          j.host !== 'mac' &&
          (j.lease?.immediate || j.short || light.has(j.id))
      )
      .map((j) => j.id)
  )
  for (const id of light) {
    if (id.startsWith('vps-heavy:')) {
      own.add(id)
    }
  }
  // O que roda de verdade (vagas próprias e leves ficam de fora).
  const running = active.filter(
    (j) => j.status === 'running' && j.host !== 'mac' && !own.has(j.id)
  ).length
  // Freio: só entra até o piso (0 = fila causou; 1 = carga de fora e nada pesado rodando).
  if (brakeFloor !== null) {
    cap = { ...cap, brakeRoom: Math.max(0, brakeFloor - running - scriptRunning) }
  }
  const file = leases.find((lease) => lease.maxJobsFile)?.maxJobsFile
  const text = (file ? await readText(file) : null)?.trim()
  // "auto" vale já: os leases antigos ainda trazem o número fixo de antes.
  const computed = file ? await readComputed(path.dirname(file)) : null
  const written = text === 'auto' ? (computed?.slots ?? 0) : Number(text)
  const slots =
    Number.isInteger(written) && written > 0
      ? written
      : Math.max(0, ...leases.map((lease) => lease.maxJobs ?? 0))
  if (!slots) {
    return { vpsCap: cap, planning: settings, own, auto: false, tuning: DEFAULT_LEASE_TUNING }
  }
  // Freio ativo (não só de CPU): o teto vira o que roda de verdade.
  const hold = (n: number): number =>
    brakeFloor === null ? n : capWhileBraking(n, Math.max(1, running, brakeFloor))
  const tuning = parseTuning(
    file ? await readText(path.join(path.dirname(file), 'native.json')) : null,
    computed?.values.minJobs
  )
  if (!settings.autoConcurrency || !tuning.autoMax) {
    return {
      vpsCap: { ...cap, slots: hold(slots) + own.size },
      planning: { ...settings, autoConcurrency: false },
      own,
      auto: false,
      tuning
    }
  }
  const ceiling = hold(Math.max(1, Math.min(slots, tuning.maxJobs)))
  const floor = Math.max(1, Math.min(ceiling, tuning.minJobs))
  const reserve =
    tuning.reserveMB === null ? settings.memoryReserveBytes.vps : tuning.reserveMB * 1024 ** 2
  const { pressure, slowFactor } = file
    ? await readBrake(path.dirname(file), nowMs)
    : { pressure: undefined, slowFactor: 1 }
  return {
    // Sem amostra ainda: no meio da faixa, o máximo não anda.
    vpsCap: {
      ...cap,
      slots: ceiling,
      cpuLoad: cpuBusy() ?? (tuning.cpuLow + tuning.cpuHigh) / 2,
      ...(pressure === undefined ? {} : { pressure })
    },
    planning: {
      ...settings,
      vpsSlowFactor: slowFactor,
      concurrencyFloor: { ...settings.concurrencyFloor, vps: floor },
      concurrencyCeiling: { ...settings.concurrencyCeiling, vps: ceiling },
      concurrencyCpuLow: tuning.cpuLow,
      concurrencyCpuHigh: tuning.cpuHigh,
      concurrencyRaiseIntervalMs: tuning.raiseS * 1000,
      concurrencyLowerIntervalMs: tuning.lowerS * 1000,
      memoryReserveBytes: { ...settings.memoryReserveBytes, vps: reserve }
    },
    own,
    auto: file ? path.dirname(file) : '',
    tuning
  }
}

/** Pasta de estado do script dono desta config (mesmo arranjo do script: HEAVY_STATE_DIR/config). */
function stateDirOf(configDir: string): string {
  if (configDir === path.join(os.homedir(), '.config', 'vps-heavy')) {
    return path.join(os.homedir(), '.cache', 'vps-heavy')
  }
  return path.basename(configDir) === 'config' ? path.dirname(configDir) : configDir
}

let logWrites = Promise.resolve()
export const flushLeaseLogs = (): Promise<void> => logWrites

async function appendRotated(file: string, line: string, tuning: LeaseTuning): Promise<void> {
  await appendFile(file, `${line}\n`)
  if ((await stat(file)).size > tuning.automaxLogMB * 1024 ** 2) {
    const lines = (await readFile(file, 'utf8')).split('\n').filter(Boolean)
    await writeFile(file, `${lines.slice(-tuning.automaxLogLines).join('\n')}\n`)
  }
}

/** Porquê do limite em vigor, curto, para o `vps-heavy ls` e o automax.jsonl. */
function limitWhy(
  autoMax: number,
  cap: HostCapacity,
  s: SchedulerSettings,
  brakeFloor: number | null
): string {
  if (autoMax >= s.concurrencyCeiling.vps) {
    return brakeFloor === null ? 'teto' : 'freio'
  }
  if (cap.freeMemoryBytes < s.memoryReserveBytes.vps) {
    return 'memória'
  }
  if (cap.cpuLoad >= s.concurrencyCpuHigh && cap.pressure) {
    return 'pressão + CPU'
  }
  if (autoMax <= s.concurrencyFloor.vps) {
    return 'mínimo'
  }
  return cap.cpuLoad > s.concurrencyCpuLow && cap.pressure !== false ? 'CPU (não sobe)' : 'subindo'
}

export function tuneLeases(
  history: Pick<JobHistoryStore, 'tune'>,
  caps: HostCapacity[],
  records: JobRecord[],
  planning: SchedulerSettings,
  own: Set<string>,
  auto: string | false,
  note: { prev: number | null; brakeFloor: number | null; tuning: LeaseTuning } = {
    prev: null,
    brakeFloor: null,
    tuning: DEFAULT_LEASE_TUNING
  }
): { limits: ConcurrencyLimits; autoMax: number | null } {
  const heavy = records.filter((record) => !own.has(record.jobId))
  const limits = history.tune(caps, heavy, planning)
  const autoMax = auto === false ? null : (limits.vps ?? null)
  const cap = caps.find((c) => c.host === 'vps')
  if (auto && autoMax !== null && cap) {
    const running = heavy.filter((r) => r.status === 'running' && r.host === 'vps').length
    const why = limitWhy(autoMax, cap, planning, note.brakeFloor)
    // O `vps-heavy ls` diz "limite automático N" (e o porquê) a quem espera a vez do Orca.
    const queue = { autoMax, running, cap: planning.concurrencyCeiling.vps, why }
    const file = path.join(auto, 'orca-queue.json')
    logWrites = logWrites
      .then(async () => {
        const tmp = `${file}.${process.pid}.tmp`
        await writeFile(tmp, JSON.stringify(queue))
        await rename(tmp, file)
      })
      .catch(() => undefined)
    if (autoMax !== note.prev) {
      const line = JSON.stringify({
        t: Math.round(Date.now() / 1000),
        autoMax,
        prev: note.prev,
        cpu: Math.round(cap.cpuLoad * 100) / 100,
        pressure: cap.pressure ?? null,
        freeMB: Math.round(cap.freeMemoryBytes / 1024 ** 2),
        running,
        light: own.size,
        waiting: heavy.filter((r) => r.status === 'waiting').length,
        brake: note.brakeFloor,
        why
      })
      logWrites = logWrites
        .then(() => appendRotated(path.join(stateDirOf(auto), 'automax.jsonl'), line, note.tuning))
        .catch(() => undefined)
    }
  }
  // Faixa rápida e afins têm vagas próprias no script: não gastam o máximo pesado.
  if (auto !== false && limits.vps !== undefined) {
    limits.vps += own.size
  }
  return { limits, autoMax }
}
