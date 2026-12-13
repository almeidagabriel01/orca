// Faixa curta: comando aprendido como curto e leve não espera atrás dos longos. Vagas próprias,
// fora do máximo; a memória e o grupo exclusivo continuam barrando. Mesmo critério do script:
// curto conhecido passa se a memória dele cabe no livre menos a reserva (teto fixo só se > 0).
import { exclusiveGroupOf } from './job-planner'
import { toJobRecord } from './queue-planning'
import type { JobRecord, SchedulerSettings } from '../../shared/job-scheduler/job-scheduler-types'
import type { QueueJob } from '../../shared/job-scheduler/queue-job-types'

export function pickShortJobs(
  jobs: QueueJob[],
  freeMemoryBytes: number,
  s: SchedulerSettings,
  groupOf: (job: QueueJob) => string | null,
  top: ReadonlySet<string> = new Set()
): QueueJob[] {
  const running = jobs.filter((j) => j.status === 'running')
  const groups = new Set(running.map(groupOf).filter(Boolean))
  let slots = s.shortLaneSlots - running.filter((j) => j.short).length
  let free = freeMemoryBytes - s.shortLaneReserveBytes
  const picked: QueueJob[] = []
  for (const job of jobs
    .filter((j) => j.status === 'waiting')
    .sort(
      (a, b) =>
        Number(top.has(b.id)) - Number(top.has(a.id)) ||
        (a.manualRank ?? Infinity) - (b.manualRank ?? Infinity) ||
        b.priority - a.priority ||
        a.seq - b.seq
    )) {
    const estimate = job.lease?.estimate
    const group = groupOf(job)
    if (
      slots <= 0 ||
      !estimate ||
      estimate.samples < s.shortLaneMinSamples ||
      estimate.durationMs > s.shortLaneMaxMs ||
      (s.shortLaneMemoryCapBytes > 0 && estimate.memoryBytes > s.shortLaneMemoryCapBytes) ||
      estimate.memoryBytes > free ||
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

export function admitShortJobs(
  jobs: QueueJob[],
  records: JobRecord[],
  freeMemoryBytes: number,
  settings: SchedulerSettings,
  top: ReadonlySet<string>,
  execute: (job: QueueJob, host: 'vps') => Promise<void>
): void {
  const groupOf = (job: QueueJob) => exclusiveGroupOf(toJobRecord(job), settings)
  for (const job of pickShortJobs(jobs, freeMemoryBytes, settings, groupOf, top)) {
    job.short = true
    void execute(job, 'vps')
    const record = records.find((r) => r.jobId === job.id)
    if (record) {
      record.status = 'running'
      record.host = 'vps'
      record.startedAtMs = job.startedAtMs
    }
  }
}
