import { readFile, rename, writeFile } from 'node:fs/promises'
import type {
  DurationStats,
  HistoryEntry,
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

export function recordRun(
  history: JobHistory,
  run: {
    key: string
    kind: string
    durationMs: number
    peakMemoryBytes: number
    cpu: number
    nowMs: number
  },
  s: SchedulerSettings
): JobHistory {
  const prev = history[run.key]
  const durations = [...(prev?.durationsMs ?? []), run.durationMs].slice(
    -s.historyMaxSamplesPerSignature
  )
  const n = durations.length
  const entry: HistoryEntry = {
    key: run.key,
    kind: run.kind,
    durationsMs: durations,
    emaMs: prev ? prev.emaMs + s.emaAlpha * (run.durationMs - prev.emaMs) : run.durationMs,
    peakMemoryBytes: Math.max(prev?.peakMemoryBytes ?? 0, run.peakMemoryBytes),
    meanCpu: prev
      ? prev.meanCpu + (run.cpu - prev.meanCpu) / Math.min(n, s.historyMaxSamplesPerSignature)
      : run.cpu,
    lastSeenMs: run.nowMs
  }
  return pruneHistory({ ...history, [run.key]: entry }, run.nowMs, s)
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
      ? (parsed as JobHistory)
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
