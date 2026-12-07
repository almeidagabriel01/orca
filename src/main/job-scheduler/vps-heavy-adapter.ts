import type { HeavyCommandQueue } from '../../shared/diagnostics/process-stats-types'
import type {
  HostId,
  JobRecord,
  JobSignature
} from '../../shared/job-scheduler/job-scheduler-types'
import { computeSignature } from './job-signature'

/** Jobs do script vps-heavy (fora da fila nativa) como JobRecord, para entrar na estimativa. */
export function heavyQueueToJobRecords(
  queue: HeavyCommandQueue | null,
  host: HostId = 'vps',
  makeSignature: (command: string, cwd: string) => JobSignature = computeSignature
): JobRecord[] {
  return (
    (queue?.jobs ?? [])
      // `moved`: o processo roda no peer, sem vaga aqui.
      .filter((job) => job.status !== 'moved')
      .map((job) => ({
        jobId: `vps-heavy:${job.pid}`,
        signature: makeSignature(job.command, job.cwd),
        command: job.command,
        cwd: job.cwd,
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: moved jobs are filtered out above, leaving running or waiting.
        status: job.status as 'running' | 'waiting',
        queuedAtMs: job.queuedAt,
        startedAtMs: job.startedAt,
        priority: 0,
        exclusiveGroup: job.group ?? null,
        host,
        // O script já decidiu onde roda; o planejador não manda esses ao Mac.
        pinnedHost: host,
        memoryBytes: job.memory ?? null
      }))
  )
}

export const countRunning = (records: JobRecord[]): number =>
  records.filter((record) => record.status === 'running').length
