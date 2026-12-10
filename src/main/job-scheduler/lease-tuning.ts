// Máximo de jobs para as vagas do vps-heavy: sobe e desce sozinho até o teto de `vps-heavy slots`.
// Tudo editável em `native.json`, ao lado do `max-jobs`, e vale na hora. O script confere cada vaga
// (memória inclusive), então o ajuste daqui nunca passa da capacidade.
import { readFile, writeFile } from 'node:fs/promises'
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
import { capWhileBraking } from './vps-heavy-config'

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
}

export const DEFAULT_LEASE_TUNING: LeaseTuning = {
  autoMax: true,
  // Piso pela máquina: CPU cheia por trabalho de fora derrubava o máximo para 2 e ele não voltava.
  minJobs: Math.max(2, Math.round(os.cpus().length * 0.6)),
  maxJobs: 64,
  cpuLow: 0.9,
  cpuHigh: 0.98,
  raiseS: 60,
  lowerS: 30,
  reserveMB: null
}

async function readText(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8')
  } catch {
    return null
  }
}

function parseTuning(text: string | null): LeaseTuning {
  const tuning = { ...DEFAULT_LEASE_TUNING }
  try {
    const raw: unknown = JSON.parse(text ?? '{}')
    if (typeof raw !== 'object' || raw === null) {
      return tuning
    }
    for (const [key, value] of Object.entries(raw)) {
      if (key === 'autoMax' && typeof value === 'boolean') {
        tuning.autoMax = value
      } else if (key !== 'autoMax' && key in tuning && typeof value === 'number' && value >= 0) {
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
}

export async function leasePlanning(
  cap: HostCapacity,
  settings: SchedulerSettings,
  active: QueueJob[],
  cpuBusy: () => number | null,
  brakeFloor: number | null = null
): Promise<LeasePlanning> {
  const leases = active.flatMap((j) => (j.lease ? [j.lease] : []))
  const own = new Set(
    active.filter((j) => j.status === 'running' && (j.lease?.immediate || j.short)).map((j) => j.id)
  )
  const file = leases.find((lease) => lease.maxJobsFile)?.maxJobsFile
  const written = Number((file ? await readText(file) : null)?.trim())
  const slots =
    Number.isInteger(written) && written > 0
      ? written
      : Math.max(0, ...leases.map((lease) => lease.maxJobs ?? 0))
  if (!slots) {
    return { vpsCap: cap, planning: settings, own, auto: false }
  }
  // Freio ativo: o teto vira o que já roda, mas nunca abaixo do mínimo garantido quando o freio é só de CPU
  // (as vagas próprias da faixa rápida ficam de fora).
  const running = active.filter((j) => j.status === 'running' && !own.has(j.id)).length
  const hold = (n: number): number =>
    brakeFloor === null ? n : capWhileBraking(n, Math.max(1, running, brakeFloor))
  const tuning = parseTuning(
    file ? await readText(path.join(path.dirname(file), 'native.json')) : null
  )
  if (!settings.autoConcurrency || !tuning.autoMax) {
    return {
      vpsCap: { ...cap, slots: hold(slots) + own.size },
      planning: { ...settings, autoConcurrency: false },
      own,
      auto: false
    }
  }
  const ceiling = hold(Math.max(1, Math.min(slots, tuning.maxJobs)))
  const floor = Math.max(1, Math.min(ceiling, tuning.minJobs))
  const reserve =
    tuning.reserveMB === null ? settings.memoryReserveBytes.vps : tuning.reserveMB * 1024 ** 2
  return {
    // Sem amostra ainda: no meio da faixa, o máximo não anda.
    vpsCap: { ...cap, slots: ceiling, cpuLoad: cpuBusy() ?? (tuning.cpuLow + tuning.cpuHigh) / 2 },
    planning: {
      ...settings,
      concurrencyFloor: { ...settings.concurrencyFloor, vps: floor },
      concurrencyCeiling: { ...settings.concurrencyCeiling, vps: ceiling },
      concurrencyCpuLow: tuning.cpuLow,
      concurrencyCpuHigh: tuning.cpuHigh,
      concurrencyRaiseIntervalMs: tuning.raiseS * 1000,
      concurrencyLowerIntervalMs: tuning.lowerS * 1000,
      memoryReserveBytes: { ...settings.memoryReserveBytes, vps: reserve }
    },
    own,
    auto: file ? path.dirname(file) : ''
  }
}

export function tuneLeases(
  history: Pick<JobHistoryStore, 'tune'>,
  caps: HostCapacity[],
  records: JobRecord[],
  planning: SchedulerSettings,
  own: Set<string>,
  auto: string | false
): { limits: ConcurrencyLimits; autoMax: number | null } {
  const heavy = records.filter((record) => !own.has(record.jobId))
  const limits = history.tune(caps, heavy, planning)
  const autoMax = auto === false ? null : (limits.vps ?? null)
  if (auto && autoMax !== null) {
    // O `vps-heavy ls` diz "limite automático N" a quem espera a vez do Orca.
    void writeFile(path.join(auto, 'orca-queue.json'), JSON.stringify({ autoMax })).catch(
      () => undefined
    )
  }
  // Faixa rápida e afins têm vagas próprias no script: não gastam o máximo pesado.
  if (auto !== false && limits.vps !== undefined) {
    limits.vps += own.size
  }
  return { limits, autoMax }
}
