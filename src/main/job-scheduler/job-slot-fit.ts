import type {
  Estimate,
  HostCapacity,
  SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'

export type Interval = {
  start: number
  end: number
  mem: number
  group: string | null
  running?: boolean
  /** Job do vps-heavy: quem o admite é o script, não esta fila. */
  external?: boolean
}

/** Primeiro instante >= from em que o job cabe no host durante toda a duração (vaga, grupo, memória).
 *  Olhar a duração inteira é o que faz o backfill não empurrar a reserva de um job grande. */
export function earliestStart(
  intervals: Interval[],
  from: number,
  est: Estimate,
  group: string | null,
  cap: HostCapacity,
  s: SchedulerSettings,
  durationMs: number
): number {
  // Orçamento: livre agora + o que os jobs já rodando usam (eles estão nos intervalos) - reserva.
  const budget =
    cap.freeMemoryBytes +
    intervals.filter((i) => i.running).reduce((a, i) => a + i.mem, 0) -
    s.memoryReserveBytes[cap.host]
  const candidates = [from, ...intervals.map((i) => i.end).filter((t) => t > from)].sort(
    (a, b) => a - b
  )
  const fitsAt = (t: number): boolean => {
    const live = intervals.filter((i) => i.start <= t && i.end > t)
    // No automático, jobs do vps-heavy não tiram o piso da fila nativa: o script já os admite sozinho.
    const full =
      live.length >= cap.slots &&
      !(s.autoConcurrency && live.filter((i) => !i.external).length < s.concurrencyFloor[cap.host])
    if (full || (group && live.some((i) => i.group === group))) {
      return false
    }
    const used = live.reduce((a, i) => a + i.mem, 0)
    // Job maior que o orçamento só entra com o host vazio (senão trava para sempre); no piso do freio, nunca.
    return (live.length === 0 && cap.brakeRoom === undefined) || used + est.memoryBytes <= budget
  }
  for (const t of candidates) {
    const later = intervals.map((i) => i.start).filter((x) => x > t && x < t + durationMs)
    if ([t, ...later].every(fitsAt)) {
      return t
    }
  }
  // No freio, quem não cabe na memória não entra pelo piso: fica para o plano seguinte.
  return cap.brakeRoom === undefined ? candidates.at(-1)! : Math.max(candidates.at(-1)!, from + 1)
}
