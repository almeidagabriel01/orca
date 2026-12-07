import os from 'node:os'
import type {
  HostCapacity,
  HostId,
  JobRecord,
  Plan,
  SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
import type { PinnedSignature, QueueJob } from '../../shared/job-scheduler/queue-job-types'
import { isEnvironmentFailure, type FailureCause } from './failure-classifier'
import { recordRun, type JobHistory } from './job-history'
import { planJobs } from './job-planner'
import { computeSignature } from './job-signature'

export type HistoryStore = {
  load(): Promise<JobHistory>
  get(): JobHistory
  record(run: {
    command: string
    cwd: string
    host: HostId
    ok: boolean
    exitCode?: number
    failureCause?: FailureCause
    durationMs: number
    peakMemoryBytes: number
    cpu: number
  }): Promise<JobHistory> | JobHistory
  listPinned?(): PinnedSignature[]
  releasePinned?(signature: string): Promise<boolean> | boolean
  flush?(): Promise<void>
}

export function createMemoryHistoryStore(
  getSettings: () => SchedulerSettings,
  now: () => number
): HistoryStore {
  let history: JobHistory = {}
  const pinned = new Map<string, PinnedSignature>()
  return {
    load: async () => history,
    get: () => history,
    record: (run) => {
      const sig = computeSignature(run.command, run.cwd)
      const nowMs = now()
      history = recordRun(
        history,
        {
          key: sig.key,
          kind: sig.kind,
          durationMs: run.durationMs,
          peakMemoryBytes: run.peakMemoryBytes,
          cpu: run.cpu,
          nowMs
        },
        getSettings()
      )
      if (
        run.host === 'mac' &&
        !run.ok &&
        run.failureCause &&
        isEnvironmentFailure(run.failureCause)
      ) {
        pinned.set(sig.key, {
          signature: sig.key,
          label: sig.normalizedCommand,
          reason: run.failureCause,
          since: nowMs,
          expiresAt: null
        })
      }
      return history
    },
    listPinned: () => [...pinned.values()],
    releasePinned: (signature) => pinned.delete(signature)
  }
}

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
    memoryBytes: job.metrics?.peakMemoryBytes ?? null
  }
}

/** Roda planJobs respeitando jobs explicitamente fixados na VPS (--host vps ou pós-host-lost). */
export function planWithHostPrefs(
  records: JobRecord[],
  jobsById: ReadonlyMap<string, QueueJob>,
  vpsCap: HostCapacity,
  macCap: HostCapacity,
  history: JobHistory,
  settings: SchedulerSettings,
  nowMs: number
): Plan {
  const basePlan = planJobs(records, [vpsCap, macCap], history, settings, nowMs)
  const pinnedMismatch = basePlan.some((entry) => {
    const job = jobsById.get(entry.jobId)
    return job?.status === 'waiting' && job.hostPref === 'vps' && entry.host === 'mac'
  })
  if (!pinnedMismatch) {
    return basePlan
  }
  const vpsOnlyPlan = planJobs(
    records,
    [vpsCap, { ...macCap, reachable: false }],
    history,
    settings,
    nowMs
  )
  const vpsById = new Map(vpsOnlyPlan.map((entry) => [entry.jobId, entry]))
  const merged = basePlan.map((entry) => {
    const job = jobsById.get(entry.jobId)
    if (job?.status === 'waiting' && job.hostPref === 'vps' && entry.host === 'mac') {
      const vpsEntry = vpsById.get(entry.jobId)
      if (vpsEntry) {
        return { ...vpsEntry, reason: `${vpsEntry.reason}; fixado na VPS` }
      }
    }
    return entry
  })
  merged.sort((a, b) => a.etaStartMs - b.etaStartMs || a.position - b.position)
  return merged.map((entry, index) => ({ ...entry, position: index }))
}
