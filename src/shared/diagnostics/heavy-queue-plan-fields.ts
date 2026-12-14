import {
  HEAVY_JOB_WAIT_CODES,
  type HeavyCommandJob,
  type HeavyJobScheduling,
  type HeavyJobWait,
  type HeavyQueueCapacity
} from './process-stats-types'

// Why bounded: the script, or a paired server relaying it, may run on another machine.
const MAX_REASON_CHARS = 256
const MAX_SIZE = 1e9

type JobPlanFields = Pick<
  HeavyCommandJob,
  | 'estimate'
  | 'wait'
  | 'reason'
  | 'etaS'
  | 'idle'
  | 'light'
  | 'dedupeOf'
  | 'scheduler'
  | 'grantedLease'
  | 'hold'
  | 'watch'
>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_SIZE
    ? value
    : null
}

function amount(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_SIZE
    ? value
    : null
}

function pidOf(value: unknown): number | null {
  const pid = count(value)
  return pid !== null && pid > 0 ? pid : null
}

function parseWait(value: unknown): HeavyJobWait | null {
  if (!isRecord(value)) {
    return null
  }
  const code = HEAVY_JOB_WAIT_CODES.find((known) => known === value.code)
  if (!code) {
    return null
  }
  const needMB = count(value.needMB)
  // The script goes negative once running jobs hold more than is left; that reads as none free.
  const freeMB = count(typeof value.freeMB === 'number' ? Math.max(0, value.freeMB) : null)
  const load = amount(value.load)
  const maxLoad = amount(value.maxLoad)
  const pid = pidOf(value.pid)
  const path = typeof value.path === 'string' && value.path ? value.path.slice(0, 128) : null
  return {
    code,
    ...(needMB !== null ? { needMB } : {}),
    ...(freeMB !== null ? { freeMB } : {}),
    ...(load !== null ? { load } : {}),
    ...(maxLoad !== null ? { maxLoad } : {}),
    ...(pid !== null ? { pid } : {}),
    ...(path !== null ? { path } : {})
  }
}

const CONFIDENCES = ['low', 'medium', 'high'] as const
const SOURCES = ['history', 'kind-default', 'global-default'] as const
const HOST_DECISION_SOURCES = ['learned', 'heuristic', 'exploration', 'manual'] as const

function parseHostDecision(value: unknown): HeavyJobScheduling['hostDecision'] {
  if (!isRecord(value)) {
    return undefined
  }
  const source = HOST_DECISION_SOURCES.find((s) => s === value.source)
  const macSuccesses = count(value.macSuccesses)
  const macFailures = count(value.macFailures)
  return source && macSuccesses !== null && macFailures !== null
    ? { source, macSuccesses, macFailures }
    : undefined
}

function parseScheduling(value: unknown): HeavyJobScheduling | null {
  if (!isRecord(value)) {
    return null
  }
  const host = value.host === 'vps' || value.host === 'mac' ? value.host : null
  const confidence = CONFIDENCES.find((c) => c === value.confidence)
  const source = SOURCES.find((s) => s === value.source)
  const hostDecision = parseHostDecision(value.hostDecision)
  return host && confidence && source && typeof value.reason === 'string'
    ? {
        host,
        confidence,
        source,
        reason: value.reason.slice(0, MAX_REASON_CHARS),
        ...(hostDecision ? { hostDecision } : {})
      }
    : null
}

/** A job row's admission fields; older scripts write none, and each is left absent then. */
export function parseHeavyJobPlanFields(row: Record<string, unknown>): JobPlanFields {
  const running = row.status === 'running'
  const waiting = row.status === 'waiting'
  const estimate = isRecord(row.estimate) ? row.estimate : null
  const memMB = count(estimate?.memMB)
  const cpu = amount(estimate?.cpu)
  const durationS = count(estimate?.durationS)
  const samples = count(estimate?.samples)
  const p50S = count(estimate?.p50S)
  const p90S = count(estimate?.p90S)
  const watch = pidOf(row.watch)
  const wait = waiting ? parseWait(row.wait) : null
  const reason =
    waiting && typeof row.reason === 'string' && row.reason
      ? row.reason.slice(0, MAX_REASON_CHARS)
      : null
  const etaS = running || waiting ? count(row.etaS) : null
  const dedupeOf = waiting ? pidOf(row.dedupeOf) : null
  const scheduler = parseScheduling(row.scheduler)
  return {
    ...(row.hold === true ? { hold: true, ...(watch ? { watch } : {}) } : {}),
    ...(waiting &&
    typeof row.nativeId === 'string' &&
    row.nativeId &&
    typeof row.sched === 'number' &&
    row.sched > 0
      ? { grantedLease: row.nativeId.slice(0, 64) }
      : {}),
    ...(scheduler ? { scheduler } : {}),
    ...(memMB !== null && cpu !== null && durationS !== null && samples !== null
      ? {
          estimate: {
            memMB,
            cpu,
            durationS,
            samples,
            ...(p50S !== null && p90S !== null && p90S >= p50S ? { p50S, p90S } : {})
          }
        }
      : {}),
    ...(wait ? { wait } : {}),
    ...(reason ? { reason } : {}),
    ...(etaS !== null ? { etaS } : {}),
    ...(running && row.idle === true ? { idle: true } : {}),
    ...(running && typeof row.light === 'boolean' ? { light: row.light } : {}),
    ...(dedupeOf !== null ? { dedupeOf } : {})
  }
}

/** The listing's admission capacity; null when absent or malformed. */
export function parseHeavyQueueCapacity(value: unknown): HeavyQueueCapacity | null {
  if (!isRecord(value)) {
    return null
  }
  const memAvailMB = count(value.memAvailMB)
  const marginMB = count(value.marginMB)
  const reservedMB = count(value.reservedMB)
  const cpuBusy = amount(value.cpuBusy)
  const ncpu = count(value.ncpu)
  const maxCpu = amount(value.maxCpu)
  const cap = count(value.cap)
  return memAvailMB !== null &&
    marginMB !== null &&
    reservedMB !== null &&
    cpuBusy !== null &&
    ncpu !== null &&
    maxCpu !== null &&
    cap !== null
    ? { memAvailMB, marginMB, reservedMB, cpuBusy, ncpu, maxCpu, cap }
    : null
}
