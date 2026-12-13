import { readFile, rename, writeFile } from 'node:fs/promises'
import { HOST_ENV_FAILURE_CAUSES } from '../../shared/job-scheduler/job-failure-cause'
import type {
  DurationStats,
  FailureCause,
  HistoryEntry,
  HostId,
  HostStats,
  SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'

export type JobHistory = Record<string, HistoryEntry>

const DAY_MS = 86_400_000

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) {
    return 0
  }
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[idx]!
}

export type RunRecord = {
  key: string
  kind: string
  host?: HostId
  /** false = a execução falhou; só os sucessos entram nas durações. Padrão: true. */
  ok?: boolean
  failureCause?: FailureCause
  durationMs: number
  peakMemoryBytes: number
  cpu: number
  nowMs: number
}

const EMPTY_HOST: HostStats = {
  runs: 0,
  successes: 0,
  failures: 0,
  successStreak: 0,
  lastEnvFailureMs: null,
  lastFailureCause: null,
  emaMs: 0
}

function updateHostStats(
  prev: HostStats | undefined,
  run: RunRecord,
  s: SchedulerSettings
): HostStats {
  const h = prev ?? EMPTY_HOST
  if (run.ok ?? true) {
    return {
      ...h,
      runs: h.runs + 1,
      successes: h.successes + 1,
      successStreak: h.successStreak + 1,
      emaMs: h.successes === 0 ? run.durationMs : h.emaMs + s.emaAlpha * (run.durationMs - h.emaMs)
    }
  }
  const env = !!run.failureCause && HOST_ENV_FAILURE_CAUSES.includes(run.failureCause)
  return {
    ...h,
    runs: h.runs + 1,
    failures: h.failures + 1,
    successStreak: env ? 0 : h.successStreak,
    lastEnvFailureMs: env ? run.nowMs : h.lastEnvFailureMs,
    lastFailureCause: run.failureCause ?? h.lastFailureCause
  }
}

export function recordRun(history: JobHistory, run: RunRecord, s: SchedulerSettings): JobHistory {
  const prev = history[run.key]
  const ok = run.ok ?? true
  const hosts = run.host
    ? { ...prev?.hosts, [run.host]: updateHostStats(prev?.hosts?.[run.host], run, s) }
    : prev?.hosts
  // Falha não entra nas durações nem na memória: o comando não rodou até o fim.
  // Exceção: morte por memória prova que ele precisa de pelo menos o pico visto.
  if (!ok) {
    const entry: HistoryEntry = {
      ...prev,
      key: run.key,
      kind: run.kind,
      durationsMs: prev?.durationsMs ?? [],
      emaMs: prev?.emaMs ?? 0,
      ...(run.failureCause === 'out-of-memory'
        ? { oomFloorBytes: Math.max(prev?.oomFloorBytes ?? 0, run.peakMemoryBytes) }
        : {}),
      peakMemoryBytes:
        run.failureCause === 'out-of-memory'
          ? Math.max(prev?.peakMemoryBytes ?? 0, run.peakMemoryBytes)
          : (prev?.peakMemoryBytes ?? 0),
      meanCpu: prev?.meanCpu ?? 0,
      lastSeenMs: run.nowMs,
      hosts
    }
    return pruneHistory({ ...history, [run.key]: entry }, run.nowMs, s)
  }
  const durations = [...(prev?.durationsMs ?? []), run.durationMs].slice(
    -s.historyMaxSamplesPerSignature
  )
  const n = durations.length
  const entry: HistoryEntry = {
    ...prev,
    key: run.key,
    kind: run.kind,
    durationsMs: durations,
    memoryPeaks:
      run.peakMemoryBytes > 0
        ? [...(prev?.memoryPeaks ?? []), run.peakMemoryBytes].slice(
            -s.historyMaxSamplesPerSignature
          )
        : prev?.memoryPeaks,
    emaMs: prev?.durationsMs.length
      ? prev.emaMs + s.emaAlpha * (run.durationMs - prev.emaMs)
      : run.durationMs,
    peakMemoryBytes: Math.max(prev?.peakMemoryBytes ?? 0, run.peakMemoryBytes),
    meanCpu: prev?.durationsMs.length
      ? prev.meanCpu + (run.cpu - prev.meanCpu) / Math.min(n, s.historyMaxSamplesPerSignature)
      : run.cpu,
    lastSeenMs: run.nowMs,
    hosts
  }
  return pruneHistory({ ...history, [run.key]: entry }, run.nowMs, s)
}

/** Falha de ambiente ainda válida e sem sucesso depois dela. */
export function isPinnedByEnvFailure(
  host: HostStats,
  s: SchedulerSettings,
  nowMs: number
): boolean {
  return (
    host.lastEnvFailureMs !== null &&
    host.successStreak === 0 &&
    nowMs - host.lastEnvFailureMs < s.macEnvFailureExpireDays * DAY_MS
  )
}

/** Remove expirados e, acima do limite, os menos recentes. */
export function pruneHistory(history: JobHistory, nowMs: number, s: SchedulerSettings): JobHistory {
  const cutoff = nowMs - s.historyExpireDays * DAY_MS
  const kept = Object.values(history)
    .filter((e) => e.lastSeenMs >= cutoff)
    .sort((a, b) => b.lastSeenMs - a.lastSeenMs)
    .slice(0, s.historyMaxEntries)
  const out: JobHistory = {}
  for (const e of kept) {
    out[e.key] = e
  }
  // Tamanho máximo do arquivo: descarta o mais antigo até caber.
  while (kept.length > 1 && JSON.stringify(out).length > s.historyMaxBytes) {
    delete out[kept.pop()!.key]
  }
  return out
}

export function statsFor(entry: HistoryEntry): DurationStats {
  const sorted = [...entry.durationsMs].sort((a, b) => a - b)
  return {
    samples: sorted.length,
    meanMs: entry.emaMs,
    p50Ms: percentile(sorted, 50),
    p90Ms: percentile(sorted, 90),
    peakMemoryBytes: entry.peakMemoryBytes,
    meanCpu: entry.meanCpu
  }
}

export async function loadHistory(file: string): Promise<JobHistory> {
  try {
    const parsed: unknown = JSON.parse(await readFile(file, 'utf8'))
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: our own history file; load failures fall back to empty.
        (parsed as JobHistory)
      : {}
  } catch {
    return {}
  }
}

export async function saveHistory(file: string, history: JobHistory): Promise<void> {
  const tmp = `${file}.tmp`
  await writeFile(tmp, JSON.stringify(history))
  await rename(tmp, file)
}
