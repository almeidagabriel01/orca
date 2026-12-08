// Faixa curta: comando aprendido como curto e leve não espera atrás dos longos. Vagas próprias,
// fora do máximo; a memória e o grupo exclusivo continuam barrando.
import type { SchedulerSettings } from '../../shared/job-scheduler/job-scheduler-types'
import type { QueueJob } from '../../shared/job-scheduler/queue-job-types'

export function pickShortJobs(
  jobs: QueueJob[],
  freeMemoryBytes: number,
  s: SchedulerSettings,
  groupOf: (job: QueueJob) => string | null
): QueueJob[] {
  const running = jobs.filter((j) => j.status === 'running')
  const groups = new Set(running.map(groupOf).filter(Boolean))
  let slots = s.shortLaneSlots - running.filter((j) => j.short).length
  let free = freeMemoryBytes - s.shortLaneReserveBytes
  const picked: QueueJob[] = []
  for (const job of jobs.filter((j) => j.status === 'waiting').sort((a, b) => a.seq - b.seq)) {
    const estimate = job.lease?.estimate
    const group = groupOf(job)
    if (
      slots <= 0 ||
      !estimate ||
      estimate.samples < s.shortLaneMinSamples ||
      estimate.durationMs > s.shortLaneMaxMs ||
      estimate.memoryBytes > Math.min(s.shortLaneMaxMemoryBytes, free) ||
      (group && groups.has(group))
    ) {
      continue
    }
    slots -= 1
    free -= estimate.memoryBytes
    if (group) {
      groups.add(group)
    }
    picked.push(job)
  }
  return picked
}
