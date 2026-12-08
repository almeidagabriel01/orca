import type {
  Confidence,
  Estimate,
  JobRecord,
  SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
import { statsFor, type JobHistory } from './job-history'

export function confidenceFor(samples: number, s: SchedulerSettings): Confidence {
  if (samples >= s.confidenceHighSamples) {
    return 'high'
  }
  return samples >= s.confidenceMediumSamples ? 'medium' : 'low'
}

export function estimateJob(job: JobRecord, history: JobHistory, s: SchedulerSettings): Estimate {
  const told = job.estimate
  if (told && told.samples > 0) {
    // O dono mede a árvore inteira do comando; vale mais que o que a fila viu.
    return {
      totalMs: Math.max(1000, told.durationMs),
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
      memoryBytes: s.defaultMemoryBytes
    }
  }
  const st = statsFor(entry)
  const confidence = confidenceFor(st.samples, s)
  // Poucas amostras: mistura com o padrão do tipo para não confiar em 1 execução.
  const observed = s.estimatePercentile === 90 ? st.p90Ms : (st.p50Ms + st.meanMs) / 2
  const base = kindDefault ?? s.defaultDurationMs
  const w = confidence === 'low' ? 0.5 : 1
  return {
    totalMs: Math.round(observed * w + base * (1 - w)),
    confidence,
    source: 'history',
    memoryBytes: st.peakMemoryBytes || s.defaultMemoryBytes
  }
}

/** Tempo restante de job rodando: total - decorrido, com piso. */
export function remainingMs(
  totalMs: number,
  startedAtMs: number,
  nowMs: number,
  s: SchedulerSettings
): number {
  return Math.max(s.minRemainingMs, totalMs - (nowMs - startedAtMs))
}
