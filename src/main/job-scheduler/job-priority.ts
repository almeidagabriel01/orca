// Ordem da fila: menor pontuação roda antes. Cada bônus é um "desconto" em ms sobre a duração estimada.
import type {
  Estimate,
  JobRecord,
  SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
import type { JobHistory } from './job-history'

const DAY_MS = 86_400_000

const matches = (patterns: string[], text: string): boolean =>
  patterns.some((p) => new RegExp(p, 'i').test(text))

/** Reordenar/rodar agora ensina um impulso por assinatura, que esquece sozinho. */
export function learnedBoost(
  entry: { boost?: number; boostAtMs?: number } | undefined,
  s: SchedulerSettings,
  nowMs: number
): number {
  if (!entry?.boost) {
    return 0
  }
  const age = Math.max(0, nowMs - (entry.boostAtMs ?? nowMs))
  return entry.boost * 0.5 ** (age / (s.learnedBoostHalfLifeDays * DAY_MS))
}

/** Projeto perto de entregar: o comando, o workspace ou algo recente do mesmo repo é de release. */
function isFinishing(
  job: JobRecord,
  history: JobHistory,
  s: SchedulerSettings,
  nowMs: number
): boolean {
  if (matches(s.finishingPatterns, `${job.command}\n${job.cwd}`)) {
    return true
  }
  const prefix = `${job.signature.repo}::`
  return Object.values(history).some(
    (e) =>
      e.key.startsWith(prefix) &&
      nowMs - e.lastSeenMs <= s.finishingWindowMs &&
      matches(s.finishingPatterns, e.key.slice(prefix.length))
  )
}

export type Priority = {
  /** Esperou demais: passa na frente de todos, por ordem de chegada. */
  overdue: boolean
  score: number
  why: string[]
}

export function priorityOf(
  job: JobRecord,
  est: Estimate,
  history: JobHistory,
  s: SchedulerSettings,
  nowMs: number
): Priority {
  const waited = Math.max(0, nowMs - job.queuedAtMs)
  const why: string[] = []
  let score = est.totalMs - job.priority * s.priorityWeight - waited * s.agingPerMs
  if (est.totalMs <= s.quickJobMs) {
    why.push('rápido, libera logo')
  }
  if (job.projectPriority) {
    why.push(`prioridade do projeto ${job.projectPriority}`)
  }
  if (matches(s.importantPatterns, job.command)) {
    score -= s.importantBonusMs
    why.push('release/deploy')
  }
  if (isFinishing(job, history, s, nowMs)) {
    score -= s.finishingBonusMs
    why.push('projeto perto de terminar')
  }
  const boost = learnedBoost(history[job.signature.key], s, nowMs)
  if (Math.abs(boost) >= 0.5) {
    score -= boost * s.learnedBoostMs
    why.push(boost > 0 ? 'você costuma adiantar' : 'você costuma adiar')
  }
  const overdue = waited >= s.maxWaitMs
  if (overdue) {
    why.push('esperando há muito')
  }
  return { overdue, score, why }
}
