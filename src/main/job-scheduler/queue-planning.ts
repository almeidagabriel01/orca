import os from 'node:os'
import type {
  HostCapacity,
  HostId,
  JobRecord,
  SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
import type { QueueJob } from '../../shared/job-scheduler/queue-job-types'
import { computeSignature } from './job-signature'

export function defaultHostCapacity(
  host: HostId,
  reachable: boolean,
  settings: SchedulerSettings
): HostCapacity {
  const slots = Math.max(0, settings.slotsPerHost[host])
  if (host === 'vps') {
    const cpuCount = Math.max(1, os.cpus().length)
    const load = os.loadavg()[0] ?? 0
    return {
      host: 'vps',
      reachable,
      slots,
      freeMemoryBytes: os.freemem(),
      cpuLoad: Math.min(1, load / cpuCount)
    }
  }
  return {
    host: 'mac',
    reachable,
    slots,
    freeMemoryBytes: reachable
      ? settings.memoryReserveBytes.mac + settings.defaultMemoryBytes * Math.max(1, slots)
      : 0,
    cpuLoad: 0
  }
}

export function toJobRecord(job: QueueJob): JobRecord {
  return {
    jobId: job.id,
    signature: computeSignature(job.command, job.cwd),
    command: job.command,
    cwd: job.cwd,
    status: job.status === 'running' ? 'running' : 'waiting',
    queuedAtMs: job.queuedAtMs,
    startedAtMs: job.startedAtMs,
    priority: job.priority,
    exclusiveGroup: null,
    host: job.host ?? (job.hostPref === 'mac' ? 'mac' : 'vps'),
    memoryBytes: job.metrics?.peakMemoryBytes ?? null,
    ...(job.hostPref === 'auto' ? {} : { pinnedHost: job.hostPref }),
    ...(job.manualRank === null ? {} : { manualRank: job.manualRank })
  }
}
