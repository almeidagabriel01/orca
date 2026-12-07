import type {
  HeavyCommandJob,
  HeavyCommandQueue,
  HeavyJobScheduling
} from '../../shared/diagnostics/process-stats-types'
import type { JobRecord, PlanEntry } from '../../shared/job-scheduler/job-scheduler-types'
import { nativeQueuePid, type QueueJob } from '../../shared/job-scheduler/queue-job-types'
import {
  attributeHeavyQueueWorkspaces,
  sampleHeavyCommandQueue
} from '../memory/host-heavy-command-queue'
import type { MemorySnapshotStore } from '../memory/memory-snapshot-buckets'
import { estimateJob } from './job-estimator'
import { getJobScheduler } from './job-scheduler-service'
import { getQueueService, type QueueRuntimeStore } from './queue-instance'
import { toJobRecord } from './queue-planning'
import { heavyQueueToJobRecords } from './vps-heavy-adapter'

/** Junta a decisão do planejador às linhas do vps-heavy e acrescenta os jobs da fila nativa. */
export async function addNativeQueue(
  queue: HeavyCommandQueue | null,
  store: QueueRuntimeStore,
  now = Date.now()
): Promise<HeavyCommandQueue | null> {
  const scheduler = getJobScheduler(store)
  const settings = scheduler.settings()
  const service = getQueueService(store)
  // Vaga concedida já é uma linha do script (com os controles dele).
  const native = service
    .list()
    .filter((j) => !j.lease && (j.status === 'running' || j.status === 'waiting'))
  if (!settings.enabled && native.length === 0) {
    return queue
  }
  if (!queue && native.length === 0) {
    return null
  }
  const plan = new Map((await service.plan()).map((entry) => [entry.jobId, entry]))
  const history = scheduler.history.get()
  const describe = (
    record: JobRecord,
    entry: PlanEntry | undefined
  ): { scheduler?: HeavyJobScheduling; etaS?: number } => {
    if (!entry) {
      return {}
    }
    const at = record.status === 'running' ? entry.etaEndMs : entry.etaStartMs
    return {
      scheduler: {
        host: entry.host,
        reason: entry.reason,
        confidence: entry.confidence,
        source: estimateJob(record, history, settings).source,
        hostDecision: entry.hostDecision
      },
      etaS: Math.max(0, Math.round((at - now) / 1000))
    }
  }
  const external = new Map(heavyQueueToJobRecords(queue).map((r) => [r.jobId, r]))
  const scriptJobs = (queue?.jobs ?? []).map((job) => {
    const id = `vps-heavy:${job.pid}`
    const record = external.get(id)
    if (!record) {
      return job
    }
    const { etaS, ...rest } = describe(record, plan.get(id))
    // O ETA do próprio script vence: é ele quem roda esses jobs.
    return { ...job, ...rest, etaS: job.etaS ?? etaS }
  })
  const lastPosition = Math.max(0, ...scriptJobs.map((job) => job.position ?? 0))
  const order = (j: QueueJob): number => plan.get(j.id)?.position ?? Number.MAX_SAFE_INTEGER
  const waiting = native.filter((j) => j.status === 'waiting').sort((a, b) => order(a) - order(b))
  const nativeJobs = native.map((job): HeavyCommandJob => {
    const running = job.status === 'running'
    return {
      pid: nativeQueuePid(job.seq),
      status: running ? 'running' : 'waiting',
      slot: null,
      position: running ? null : lastPosition + waiting.indexOf(job) + 1,
      ordered: !running,
      direct: false,
      extra: false,
      queuedAt: job.queuedAtMs,
      startedAt: job.startedAtMs,
      cwd: job.cwd,
      command: job.command,
      ...describe(toJobRecord(job), plan.get(job.id))
    }
  })
  return {
    ...(queue ?? {
      readAt: now,
      slots: settings.slotsPerHost.vps,
      controls: true,
      canStop: true,
      jobs: []
    }),
    jobs: [...scriptJobs, ...nativeJobs]
  }
}

/** This host's queue at the Resource Manager's cadence, its jobs named by workspace; null without one. */
export async function collectHeavyCommandQueue(
  store: MemorySnapshotStore
): Promise<HeavyCommandQueue | null> {
  const sample = await sampleHeavyCommandQueue()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: both members are checked before use.
  const host = store as Partial<QueueRuntimeStore>
  const queue =
    host.getSettings && host.getProfileStorageDirectory
      ? // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: both members were just checked.
        await addNativeQueue(sample, host as QueueRuntimeStore).catch(() => sample)
      : sample
  return queue && attributeHeavyQueueWorkspaces(queue, store)
}
