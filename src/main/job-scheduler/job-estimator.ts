import type {
  Confidence,
  Estimate,
  JobRecord,
  SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
import { percentile, statsFor, type JobHistory } from './job-history'

export function confidenceFor(samples: number, s: SchedulerSettings): Confidence {
  if (samples >= s.confidenceHighSamples) {
    return 'high'
  }
  return samples >= s.confidenceMediumSamples ? 'medium' : 'low'
}

function tailAllowed(rx: string | undefined, command: string): boolean {
  try {
    return rx === undefined || new RegExp(rx).test(command)
  } catch {
    return true
  }
}

export function estimateJob(job: JobRecord, history: JobHistory, s: SchedulerSettings): Estimate {
  const told = job.estimate
  if (told && told.samples > 0) {
    // O dono mede a árvore inteira do comando; vale mais que o que a fila viu.
    return {
      totalMs: Math.max(1000, told.durationMs),
      p50Ms: told.p50Ms,
      p90Ms: told.p90Ms,
      confidence: confidenceFor(told.samples, s),
      source: 'history',
      memoryBytes: told.memoryBytes
    }
  }
  const entry = history[job.signature.key]
  const kindDefault = s.kindDefaultDurationMs[job.signature.kind]
  if (!entry || entry.durationsMs.length === 0) {
    return {
      totalMs: kindDefault ?? s.defaultDurationMs,
      confidence: 'low',
      source: kindDefault === undefined ? 'global-default' : 'kind-default',
      memoryBytes: Math.max(entry?.oomFloorBytes ?? 0, s.defaultMemoryBytes)
    }
  }
  const st = statsFor(entry)
  const confidence = confidenceFor(st.samples, s)
  // Poucas amostras: mistura com o padrão do tipo para não confiar em 1 execução.
  const tuning = s.estimateTuning
  const tail = tuning
    ? percentile(
        [...entry.durationsMs].sort((a, b) => a - b),
        tuning.tailPct * 100
      )
    : st.p90Ms
  const longTail =
    tailAllowed(s.estimateTailRx, job.command) && tail > st.p50Ms * (tuning?.tailFactor ?? 2)
  const observed =
    s.estimatePercentile === 90 ? st.p90Ms : longTail ? tail : (st.p50Ms + st.meanMs) / 2
  const peaks = [...(entry.memoryPeaks ?? [])].sort((a, b) => a - b)
  const memory = peaks.length
    ? Math.round(percentile(peaks, (tuning?.memPct ?? 0.5) * 100) * (tuning?.memFactor ?? 1))
    : st.peakMemoryBytes
  const base = kindDefault ?? s.defaultDurationMs
  const w = confidence === 'low' ? 0.5 : 1
  return {
    p50Ms: st.p50Ms,
    p90Ms: st.p90Ms,
    totalMs: Math.round(observed * w + base * (1 - w)),
    confidence,
    source: 'history',
    memoryBytes: Math.max(entry.oomFloorBytes ?? 0, memory || s.defaultMemoryBytes)
  }
}

/** Tempo restante de job rodando: total - decorrido; passou da estimativa, conta outro tanto do que já passou. */
export function remainingMs(
  totalMs: number,
  startedAtMs: number,
  nowMs: number,
  s: SchedulerSettings
): number {
  const left = totalMs - (nowMs - startedAtMs)
  return Math.max(s.minRemainingMs, Math.abs(left))
}
