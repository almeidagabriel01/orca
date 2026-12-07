import type {
  Estimate,
  HostCapacity,
  HostId,
  JobRecord,
  Plan,
  PlanEntry,
  SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
import { estimateJob, remainingMs } from './job-estimator'
import type { JobHistory } from './job-history'

type Interval = {
  start: number
  end: number
  mem: number
  group: string | null
  running?: boolean
}

const matchesAny = (patterns: string[], text: string): boolean =>
  patterns.some((p) => {
    try {
      return new RegExp(p, 'i').test(text)
    } catch {
      return false
    }
  })

export function exclusiveGroupOf(job: JobRecord, s: SchedulerSettings): string | null {
  if (job.exclusiveGroup) {
    return job.exclusiveGroup
  }
  const hit = s.exclusiveGroupRules.find((r) => matchesAny([r.pattern], job.command))
  return hit?.group ?? null
}

/** Regras editáveis: fixo na VPS (pinned) ou allow/deny para o Mac. */
export function macEligibility(job: JobRecord, s: SchedulerSettings): { ok: boolean; why: string } {
  if (!s.offloadEnabled) {
    return { ok: false, why: 'offload desligado' }
  }
  if (matchesAny(s.pinnedToVpsPatterns, job.command)) {
    return { ok: false, why: 'fixo na VPS' }
  }
  if (matchesAny(s.offloadRules.deny, job.command)) {
    return { ok: false, why: 'negado nas regras do Mac' }
  }
  if (!matchesAny(s.offloadRules.allow, job.command)) {
    return { ok: false, why: 'fora das regras permitidas do Mac' }
  }
  return { ok: true, why: '' }
}

/** Primeiro instante >= from em que o job cabe no host (vaga, grupo exclusivo, memória). */
function earliestStart(
  intervals: Interval[],
  from: number,
  est: Estimate,
  group: string | null,
  cap: HostCapacity,
  s: SchedulerSettings
): number {
  // Orçamento: livre agora + o que os jobs já rodando usam (eles estão nos intervalos) - reserva.
  const budget =
    cap.freeMemoryBytes +
    intervals.filter((i) => i.running).reduce((a, i) => a + i.mem, 0) -
    s.memoryReserveBytes[cap.host]
  const candidates = [from, ...intervals.map((i) => i.end).filter((t) => t > from)].sort(
    (a, b) => a - b
  )
  for (const t of candidates) {
    const live = intervals.filter((i) => i.start <= t && i.end > t)
    if (live.length >= cap.slots) {
      continue
    }
    if (group && live.some((i) => i.group === group)) {
      continue
    }
    const used = live.reduce((a, i) => a + i.mem, 0)
    // Job maior que o orçamento só entra com o host vazio (senão trava para sempre).
    if (live.length === 0 || used + est.memoryBytes <= budget) {
      return t
    }
  }
  return candidates.at(-1)!
}

export function planJobs(
  jobs: JobRecord[],
  caps: HostCapacity[],
  history: JobHistory,
  s: SchedulerSettings,
  nowMs: number
): Plan {
  const capOf = new Map(caps.map((c) => [c.host, c]))
  const intervals: Record<HostId, Interval[]> = { vps: [], mac: [] }
  const entries: PlanEntry[] = []

  for (const j of jobs.filter((x) => x.status === 'running')) {
    const est = estimateJob(j, history, s)
    const end = nowMs + remainingMs(est.totalMs, j.startedAtMs ?? nowMs, nowMs, s)
    intervals[j.host].push({
      start: j.startedAtMs ?? nowMs,
      end,
      mem: j.memoryBytes ?? est.memoryBytes,
      group: exclusiveGroupOf(j, s),
      running: true
    })
    entries.push({
      jobId: j.jobId,
      host: j.host,
      position: 0,
      etaStartMs: j.startedAtMs ?? nowMs,
      etaEndMs: end,
      confidence: est.confidence,
      reason: 'rodando'
    })
  }

  // Menor estimativa primeiro, com prioridade e envelhecimento abatendo do score.
  const waiting = jobs
    .filter((x) => x.status === 'waiting')
    .map((j) => {
      const est = estimateJob(j, history, s)
      const score =
        est.totalMs -
        j.priority * s.priorityWeight -
        Math.max(0, nowMs - j.queuedAtMs) * s.agingPerMs
      return { j, est, score }
    })
    .sort((a, b) => a.score - b.score || a.j.queuedAtMs - b.j.queuedAtMs)

  for (const { j, est } of waiting) {
    const group = exclusiveGroupOf(j, s)
    const mac = macEligibility(j, s)
    const hosts: HostId[] = []
    const vps = capOf.get('vps')
    if (vps?.reachable) {
      hosts.push('vps')
    }
    const macCap = capOf.get('mac')
    if (mac.ok && macCap?.reachable) {
      hosts.push('mac')
    }
    if (hosts.length === 0) {
      // Nenhum host alcançável: mantém no host original, sem previsão.
      entries.push({
        jobId: j.jobId,
        host: j.host,
        position: 0,
        etaStartMs: nowMs,
        etaEndMs: nowMs + est.totalMs,
        confidence: est.confidence,
        reason: 'nenhum host alcançável; mantido onde está'
      })
      continue
    }
    let best: { host: HostId; start: number; end: number } | null = null
    for (const h of hosts) {
      const start = earliestStart(intervals[h], nowMs, est, group, capOf.get(h)!, s)
      const end = start + est.totalMs + (h !== j.host ? s.hostSwitchPenaltyMs : 0)
      if (!best || end < best.end) {
        best = { host: h, start, end }
      }
    }
    const b = best!
    intervals[b.host].push({
      start: b.start,
      end: b.end,
      mem: est.memoryBytes,
      group
    })
    const reasons = [
      `estimativa ${Math.round(est.totalMs / 1000)}s (${est.confidence})`,
      b.start > nowMs
        ? `espera vaga/memória/grupo até +${Math.round((b.start - nowMs) / 1000)}s`
        : 'começa agora',
      b.host === 'mac'
        ? 'Mac livre e elegível'
        : mac.why && s.offloadEnabled
          ? `VPS: ${mac.why}`
          : 'VPS'
    ]
    if (group) {
      reasons.push(`grupo exclusivo ${group}`)
    }
    entries.push({
      jobId: j.jobId,
      host: b.host,
      position: 0,
      etaStartMs: b.start,
      etaEndMs: b.end,
      confidence: est.confidence,
      reason: reasons.join('; ')
    })
  }

  // Posição = ordem de início previsto (rodando primeiro, depois a ordem de decisão).
  const order = new Map(entries.map((e, i) => [e.jobId, i]))
  entries.sort((a, b) => a.etaStartMs - b.etaStartMs || order.get(a.jobId)! - order.get(b.jobId)!)
  return entries.map((e, i) => ({ ...e, position: i }))
}

/** Jobs esperando que o plano manda começar agora, com o host escolhido (para o executor da fila). */
export function planStarts(
  jobs: JobRecord[],
  caps: HostCapacity[],
  history: JobHistory,
  s: SchedulerSettings,
  nowMs: number
): { jobId: string; host: HostId }[] {
  const waiting = new Set(jobs.filter((j) => j.status === 'waiting').map((j) => j.jobId))
  return planJobs(jobs, caps, history, s, nowMs)
    .filter((e) => waiting.has(e.jobId) && e.etaStartMs <= nowMs)
    .map((e) => ({ jobId: e.jobId, host: e.host }))
}
