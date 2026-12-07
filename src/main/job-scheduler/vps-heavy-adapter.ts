import type { HeavyCommandQueue } from '../../shared/diagnostics/process-stats-types'
import type {
  HostId,
  JobRecord,
  JobSignature
} from '../../shared/job-scheduler/job-scheduler-types'

/** Assinatura mínima; o histórico do worker A pode trocar por uma normalização melhor. */
export function basicSignature(command: string, cwd: string): JobSignature {
  const repo = cwd.split(/[/\\]/).findLast(Boolean) ?? ''
  const kind = command.trim().split(/\s+/)[0] ?? ''
  return { key: `${repo}::${command.trim()}`, repo, normalizedCommand: command.trim(), kind }
}

/** Jobs do script vps-heavy (fora da fila nativa) como JobRecord, para entrar na estimativa. */
export function heavyQueueToJobRecords(
  queue: HeavyCommandQueue | null,
  host: HostId = 'vps',
  makeSignature: (command: string, cwd: string) => JobSignature = basicSignature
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
        status: job.status as 'running' | 'waiting',
        queuedAtMs: job.queuedAt,
        startedAtMs: job.startedAt,
        priority: 0,
        exclusiveGroup: job.group ?? null,
        host,
        memoryBytes: job.memory ?? null
      }))
  )
}

export const countRunning = (records: JobRecord[]): number =>
  records.filter((record) => record.status === 'running').length
