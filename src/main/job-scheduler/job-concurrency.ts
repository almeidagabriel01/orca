// Máximo dinâmico de jobs simultâneos por host: sobe um de cada vez, desce rápido.
import type {
  HostCapacity,
  HostId,
  JobRecord,
  SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
import { estimateJob } from './job-estimator'
import type { JobHistory } from './job-history'

export type HostConcurrency = {
  limit: number
  changedMs: number
  /** Depois de morte por memória não sobe antes disso. */
  holdUntilMs: number
  /** Média móvel de duração real / duração aprendida; acima de 1 = vazão caindo. */
  slowdown: number
}

export type ConcurrencyState = Partial<Record<HostId, HostConcurrency>>

export type ConcurrencyLimits = Partial<Record<HostId, number>>

const clamp = (n: number, host: HostId, s: SchedulerSettings): number =>
  Math.min(
    Math.max(s.concurrencyCeiling[host], s.concurrencyFloor[host]),
    Math.max(s.concurrencyFloor[host], n)
  )

function initial(host: HostId, s: SchedulerSettings): HostConcurrency {
  return {
    limit: clamp(s.slotsPerHost[host], host, s),
    changedMs: 0,
    holdUntilMs: 0,
    slowdown: 1
  }
}

/** Um passo por plano: olha memória, CPU, o que roda e o que espera. */
export function stepConcurrency(
  state: ConcurrencyState,
  cap: HostCapacity,
  jobs: JobRecord[],
  history: JobHistory,
  s: SchedulerSettings,
  nowMs: number
): ConcurrencyState {
  if (!cap.reachable) {
    return state
  }
  const h = { ...(state[cap.host] ?? initial(cap.host, s)) }
  h.limit = clamp(h.limit, cap.host, s)
  const running = jobs.filter((j) => j.status === 'running' && j.host === cap.host).length
  const free = cap.freeMemoryBytes - s.memoryReserveBytes[cap.host]
  const since = nowMs - h.changedMs
  // Uso de CPU sozinho nunca baixa: só com pressão medida (memória, IO, latência, swap, PSI de CPU, jobs lentos).
  if (free < 0 || (cap.cpuLoad >= s.concurrencyCpuHigh && cap.pressure === true)) {
    if (since >= s.concurrencyLowerIntervalMs) {
      // Memória estourada: corta já para abaixo do que roda.
      const base = free < 0 ? Math.min(h.limit, Math.max(1, running)) : h.limit
      h.limit = clamp(base - 1, cap.host, s)
      h.changedMs = nowMs
    }
  } else if (
    running >= h.limit &&
    since >= s.concurrencyRaiseIntervalMs &&
    nowMs >= h.holdUntilMs &&
    (cap.cpuLoad <= s.concurrencyCpuLow || cap.pressure === false) &&
    jobs.some((j) => j.status === 'waiting' && estimateJob(j, history, s).memoryBytes <= free)
  ) {
    h.limit = clamp(h.limit + 1, cap.host, s)
    h.changedMs = nowMs
  }
  return { ...state, [cap.host]: h }
}

/** Sinais do fim de um job: morte por memória e lentidão contra o aprendido. */
export function noteFinishedRun(
  state: ConcurrencyState,
  host: HostId,
  run: { outOfMemory: boolean; slowdown: number | null },
  s: SchedulerSettings,
  nowMs: number
): ConcurrencyState {
  const h = { ...(state[host] ?? initial(host, s)) }
  if (run.outOfMemory) {
    h.limit = clamp(Math.floor(h.limit * s.concurrencyOomShrink), host, s)
    h.changedMs = nowMs
    h.holdUntilMs = nowMs + s.concurrencyOomCooldownMs
  } else if (run.slowdown !== null) {
    h.slowdown += s.emaAlpha * (run.slowdown - h.slowdown)
    if (h.slowdown > s.concurrencySlowdownRatio) {
      h.limit = clamp(h.limit - 1, host, s)
      h.changedMs = nowMs
      h.slowdown = 1
    }
  }
  return { ...state, [host]: h }
}
