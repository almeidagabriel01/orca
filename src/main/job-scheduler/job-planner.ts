import type {
  Estimate,
  HostCapacity,
  HostDecision,
  HostId,
  JobRecord,
  Plan,
  PlanEntry,
  SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
import type { ConcurrencyLimits } from './job-concurrency'
import { estimateJob, remainingMs } from './job-estimator'
import { priorityOf } from './job-priority'
import { earliestStart, type Interval } from './job-slot-fit'
import { isPinnedByEnvFailure, type JobHistory } from './job-history'

const isExternal = (j: JobRecord): boolean => j.jobId.startsWith('vps-heavy:')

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

type MacEligibility = {
  ok: boolean
  why: string
  source: HostDecision['source']
}

/** Ordem: regras manuais, o que o histórico aprendeu no Mac, heurística de partida. */
export function macEligibility(
  job: JobRecord,
  history: JobHistory,
  s: SchedulerSettings,
  nowMs: number
): MacEligibility {
  const no = (why: string, source: HostDecision['source']): MacEligibility => ({
    ok: false,
    why,
    source
  })
  if (job.pinnedHost === 'vps') {
    return no('fixado na VPS', 'manual')
  }
  if (!s.offloadEnabled) {
    return no('offload desligado', 'manual')
  }
  if (job.pinnedHost === 'mac') {
    return { ok: true, why: 'pedido no Mac', source: 'manual' }
  }
  if (matchesAny(s.pinnedToVpsPatterns, job.command)) {
    return no('fixo na VPS', 'manual')
  }
  if (matchesAny(s.offloadRules.deny, job.command)) {
    return no('negado nas regras do Mac', 'manual')
  }
  if (matchesAny(s.offloadRules.allow, job.command)) {
    return { ok: true, why: 'permitido nas regras do Mac', source: 'manual' }
  }
  const mac = history[job.signature.key]?.hosts?.mac
  if (mac && isPinnedByEnvFailure(mac, s, nowMs)) {
    return no(`falhou no ambiente do Mac (${mac.lastFailureCause})`, 'learned')
  }
  // O script olhou o que a fila não vê: clone no Mac, conteúdo dos scripts e arquivos citados.
  if (job.macVetted) {
    return { ok: true, why: 'conferido pelo vps-heavy', source: 'manual' }
  }
  if (mac && mac.successStreak >= s.macSuccessesToTrust) {
    return { ok: true, why: `${mac.successStreak} sucessos no Mac`, source: 'learned' }
  }
  if (matchesAny(s.vpsHeuristicPatterns, job.command)) {
    return no('depende da VPS', 'heuristic')
  }
  if (!matchesAny(s.macHeuristicPatterns, job.command)) {
    return no('ainda não provado no Mac', 'heuristic')
  }
  return s.explorationEnabled
    ? { ok: true, why: 'testando no Mac', source: 'exploration' }
    : no('exploração desligada', 'heuristic')
}

function decisionFor(job: JobRecord, history: JobHistory, e: MacEligibility): HostDecision {
  const mac = history[job.signature.key]?.hosts?.mac
  return { source: e.source, macSuccesses: mac?.successes ?? 0, macFailures: mac?.failures ?? 0 }
}

function durationOn(
  host: HostId,
  job: JobRecord,
  totalMs: number,
  history: JobHistory,
  s: SchedulerSettings
): number {
  if (host !== 'mac') {
    return totalMs
  }
  const mac = history[job.signature.key]?.hosts?.mac
  return (
    (job.estimate?.macSetupMs ?? s.macOverheadMs) +
    (mac?.successes ? mac.emaMs : totalMs * s.macSpeedFactor)
  )
}

export function planJobs(
  jobs: JobRecord[],
  caps: HostCapacity[],
  history: JobHistory,
  s: SchedulerSettings,
  nowMs: number,
  /** Máximos aprendidos (store.tune); só valem com autoConcurrency. */
  limits: ConcurrencyLimits = {}
): Plan {
  const capOf = new Map(
    caps.map((c) => {
      const limit = s.autoConcurrency ? limits[c.host] : undefined
      return [c.host, limit === undefined ? c : { ...c, slots: limit, auto: true }]
    })
  )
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
      running: true,
      external: isExternal(j)
    })
    entries.push({
      jobId: j.jobId,
      host: j.host,
      position: 0,
      etaStartMs: j.startedAtMs ?? nowMs,
      etaEndMs: end,
      confidence: est.confidence,
      reason: 'rodando',
      hostDecision: decisionFor(j, history, macEligibility(j, history, s, nowMs))
    })
  }

  // Ordem em job-priority; quem esperou demais vai primeiro, por chegada.
  const waiting = jobs
    .filter((x) => x.status === 'waiting')
    .map((j) => {
      const est = estimateJob(j, history, s)
      return { j, est, ...priorityOf(j, est, history, s, nowMs) }
    })
    .sort(
      (a, b) =>
        Number(!!b.j.projectPriority) - Number(!!a.j.projectPriority) ||
        (a.j.manualRank ?? Infinity) - (b.j.manualRank ?? Infinity) ||
        Number(b.overdue) - Number(a.overdue) ||
        (a.overdue ? 0 : a.score - b.score) ||
        a.j.queuedAtMs - b.j.queuedAtMs
    )

  // Quem tem prioridade (ou foi posto no topo) e ainda não cabe: nenhum comum depois dele passa na VPS.
  let barrier = nowMs
  // Freio: só entra quem cabe no piso; contado o que este plano já manda começar agora.
  // No piso, só job com histórico confiável (memória medida): sem ele, a estimativa pequena engana (incidente do Mac, 14/12).
  const startedNow: Record<HostId, number> = { vps: 0, mac: 0 }
  const braking = (h: HostId, est: Estimate): boolean => {
    const room = capOf.get(h)?.brakeRoom
    return (
      room !== undefined &&
      (startedNow[h] >= room || est.source !== 'history' || est.confidence === 'low')
    )
  }
  for (const { j, est, why } of waiting) {
    const urgent = j.priority > 0 || j.manualRank === 0
    const group = exclusiveGroupOf(j, s)
    const mac = macEligibility(j, history, s, nowMs)
    const hosts: HostId[] = []
    const vps = capOf.get('vps')
    if (vps?.reachable && !(j.pinnedHost === 'mac' && mac.ok && capOf.get('mac')?.reachable)) {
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
        reason: 'nenhum host alcançável; mantido onde está',
        hostDecision: decisionFor(j, history, mac)
      })
      continue
    }
    let best: { host: HostId; start: number; end: number } | null = null
    const tried: Partial<Record<HostId, { host: HostId; start: number; end: number }>> = {}
    for (const h of hosts) {
      const duration = durationOn(h, j, est.totalMs, history, s)
      // Fila do script ainda esperando não reserva vaga nem memória contra um job nativo.
      const seen = isExternal(j)
        ? intervals[h]
        : intervals[h].filter((i) => i.running || !i.external)
      const from = Math.max(
        h === 'vps' && !urgent ? barrier : nowMs,
        braking(h, est) ? nowMs + Math.max(1, s.replanIntervalMs) : nowMs
      )
      const start = earliestStart(seen, from, est, group, capOf.get(h)!, s, duration)
      // Exploração: assinatura não provada só vai ao Mac se a VPS está cheia e o Mac ocioso.
      const exploring = h === 'mac' && mac.source === 'exploration'
      if (exploring && best && (best.start <= nowMs || intervals.mac.length > 0)) {
        continue
      }
      const end = start + duration + (h !== j.host ? s.hostSwitchPenaltyMs : 0)
      tried[h] = { host: h, start, end }
      // Com o preparo do Mac contado: só sai da VPS quem termina antes por lá.
      if (exploring && best && j.estimate?.macSetupMs !== undefined && end >= best.end) {
        continue
      }
      // Na exploração o objetivo é começar já, não terminar antes.
      if (!best || (exploring ? start < best.start : end < best.end)) {
        best = { host: h, start, end }
      }
    }
    // VPS sem vaga agora e Mac livre: vai já, em vez de esperar. A previsão da VPS erra para menos
    // quando um job passa muito da estimativa (o restante dele tem piso de segundos).
    if (
      s.macWhenVpsFull !== false &&
      mac.source !== 'exploration' &&
      tried.mac &&
      tried.vps &&
      tried.vps.start > nowMs &&
      tried.mac.start <= nowMs
    ) {
      best = tried.mac
    }
    const b = best!
    if (braking(b.host, est)) {
      why.push('freio ativo')
    }
    if (b.start <= nowMs) {
      startedNow[b.host]++
    }
    // Preso por grupo exclusivo não segura os outros.
    if (urgent && !group && b.host === 'vps' && !isExternal(j)) {
      barrier = Math.max(barrier, b.start)
    }
    // Começa já mesmo com alguém antes esperando: encaixou sem atrasar a reserva.
    if (b.start <= nowMs && intervals[b.host].some((i) => !i.running && i.start > nowMs)) {
      why.push('encaixe sem atrasar o grande')
    }
    intervals[b.host].push({
      start: b.start,
      end: b.end,
      mem: est.memoryBytes,
      group,
      external: isExternal(j)
    })
    const span =
      est.p50Ms !== undefined && est.p90Ms !== undefined && est.p90Ms > est.p50Ms
        ? `${Math.round(est.p50Ms / 1000)}–${Math.round(est.p90Ms / 1000)}s`
        : `${Math.round(est.totalMs / 1000)}s${est.source === 'history' ? '' : '?'}`
    const reasons = [
      ...why,
      `estimativa ${span} (${est.confidence})${
        j.estimate ? `, ${j.estimate.cpu.toFixed(1)} núcleos` : ''
      }`,
      b.start > nowMs
        ? `espera vaga/memória/grupo até +${Math.round((b.start - nowMs) / 1000)}s`
        : 'começa agora',
      b.host === 'mac' ? `Mac: ${mac.why}` : s.offloadEnabled && !mac.ok ? `VPS: ${mac.why}` : 'VPS'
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
      reason: reasons.join('; '),
      hostDecision: decisionFor(j, history, mac)
    })
  }

  // Posição = ordem de decisão (rodando primeiro): só chaves estáveis. O início previsto depende da memória
  // livre do momento e fazia a ordem oscilar a cada replanejamento; a capacidade decide quem começa, não a posição.
  return entries.map((e, i) => ({ ...e, position: i }))
}

/** Jobs esperando que o plano manda começar agora, com o host escolhido (para o executor da fila). */
export function planStarts(
  jobs: JobRecord[],
  caps: HostCapacity[],
  history: JobHistory,
  s: SchedulerSettings,
  nowMs: number,
  limits?: ConcurrencyLimits
): { jobId: string; host: HostId }[] {
  const waiting = new Set(jobs.filter((j) => j.status === 'waiting').map((j) => j.jobId))
  return planJobs(jobs, caps, history, s, nowMs, limits)
    .filter((e) => waiting.has(e.jobId) && e.etaStartMs <= nowMs)
    .map((e) => ({ jobId: e.jobId, host: e.host }))
}
