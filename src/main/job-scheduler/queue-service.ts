import { randomUUID } from 'node:crypto'
import type {
  HostCapacity,
  HostId,
  JobRecord,
  Plan,
  SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
import type {
  HostPref,
  PinnedSignature,
  QueueJob
} from '../../shared/job-scheduler/queue-job-types'
import type { ExecOutcome, Executor } from './executor-types'
import type { ExecutionSettings } from './execution-settings'
import { classifyFailure, isEnvironmentFailure } from './failure-classifier'
import type { JobHistory } from './job-history'
import {
  createMemoryHistoryStore,
  defaultHostCapacity,
  planWithHostPrefs,
  toJobRecord,
  type HistoryStore
} from './queue-planning'

export type { HostPref, QueueJob, QueueJobStatus } from '../../shared/job-scheduler/queue-job-types'
export type { HistoryStore } from './queue-planning'

export type SubmitInput = { command: string; cwd: string; priority?: number; host?: HostPref }
export type MoveTo = 'up' | 'down' | 'top' | 'bottom'

export type QueueServiceDeps = {
  executors: Record<HostId, Executor>
  execution: ExecutionSettings
  /** Lido a cada decisão, para valer o que o usuário editou nas configurações. */
  scheduler: () => SchedulerSettings
  history?: HistoryStore
  /** Jobs do vps-heavy fora desta fila (entram na estimativa e ocupam vagas/memória). */
  externalJobs?: () => Promise<JobRecord[]>
  hostCapacity?: (
    host: HostId,
    reachable: boolean,
    settings: SchedulerSettings
  ) => Promise<HostCapacity> | HostCapacity
  onFinished?: (job: QueueJob, outcome: ExecOutcome) => void
  now?: () => number
}

export function createQueueService(deps: QueueServiceDeps) {
  const now = deps.now ?? Date.now
  const history = deps.history ?? createMemoryHistoryStore(deps.scheduler, now)
  const capacityOf = deps.hostCapacity ?? defaultHostCapacity
  const jobs = new Map<string, QueueJob>()
  const aborts = new Map<string, AbortController>()
  const waiters = new Map<string, (() => void)[]>()
  let historyLoaded: Promise<JobHistory> | null = null
  let pumping = false
  let pumpAgain = false

  const ensureHistoryLoaded = (): Promise<JobHistory> => {
    historyLoaded ??= history.load().catch(() => history.get())
    return historyLoaded
  }

  const trimFinished = (): void => {
    const finished = [...jobs.values()].filter((j) => j.finishedAtMs !== null)
    for (const old of finished.slice(
      0,
      Math.max(0, finished.length - deps.execution.finishedJobsKept)
    )) {
      jobs.delete(old.id)
    }
  }

  const settle = (job: QueueJob): void => {
    trimFinished()
    for (const wake of waiters.get(job.id) ?? []) {
      wake()
    }
    waiters.delete(job.id)
  }

  async function buildPlan(nowMs: number): Promise<Plan> {
    await ensureHistoryLoaded()
    const settings = deps.scheduler()
    const activeNative = [...jobs.values()].filter(
      (j) => j.status === 'running' || j.status === 'waiting'
    )
    const external = (await deps.externalJobs?.().catch(() => [])) ?? []
    const records: JobRecord[] = [...activeNative.map(toJobRecord), ...external]
    if (records.length === 0) {
      return []
    }
    const macWanted =
      settings.offloadEnabled ||
      activeNative.some((j) => j.status === 'waiting' && j.hostPref === 'mac')
    const macReachable = macWanted && (await deps.executors.mac.isReachable().catch(() => false))
    const vpsCap = await capacityOf('vps', true, settings)
    const macCap = await capacityOf('mac', macReachable, settings)
    return planWithHostPrefs(records, jobs, vpsCap, macCap, history.get(), settings, nowMs)
  }

  async function execute(job: QueueJob, host: HostId): Promise<void> {
    const abort = new AbortController()
    aborts.set(job.id, abort)
    Object.assign(job, { status: 'running', host, startedAtMs: now() })
    const outcome = await deps.executors[host].run(
      { jobId: job.id, command: job.command, cwd: job.cwd },
      abort.signal
    )
    aborts.delete(job.id)
    if (outcome.kind === 'host-lost' && host === 'mac') {
      // O Mac caiu no meio: o job nunca se perde; volta à fila, fixo na VPS.
      Object.assign(job, {
        status: 'waiting',
        host: null,
        startedAtMs: null,
        hostPref: 'vps',
        hostLostCount: job.hostLostCount + 1
      })
    } else if (outcome.kind === 'exited') {
      const ok = outcome.exitCode === 0
      const failureCause = ok ? undefined : classifyFailure(outcome.exitCode, outcome.outputTail)
      try {
        await history.record({
          command: job.command,
          cwd: job.cwd,
          host,
          ok,
          ...(outcome.exitCode !== null ? { exitCode: outcome.exitCode } : {}),
          ...(failureCause ? { failureCause } : {}),
          durationMs: outcome.durationMs,
          peakMemoryBytes: outcome.peakMemoryBytes,
          cpu: outcome.meanCpu
        })
      } catch {
        // Falha ao gravar histórico não derruba o job.
      }
      if (!ok && host === 'mac' && failureCause && isEnvironmentFailure(failureCause)) {
        // Falha de ambiente no Mac: refaz na VPS automaticamente, sem expor erro ao usuário.
        Object.assign(job, {
          status: 'waiting',
          host: null,
          startedAtMs: null,
          hostPref: 'vps',
          hostLostCount: job.hostLostCount + 1
        })
      } else {
        Object.assign(job, {
          status: ok ? 'done' : 'failed',
          finishedAtMs: now(),
          exitCode: outcome.exitCode,
          outputTail: outcome.outputTail,
          metrics: {
            peakMemoryBytes: outcome.peakMemoryBytes,
            peakCpu: outcome.peakCpu,
            meanCpu: outcome.meanCpu
          }
        })
        deps.onFinished?.(job, outcome)
        settle(job)
      }
    } else {
      Object.assign(job, {
        status: outcome.kind === 'cancelled' ? 'cancelled' : 'failed',
        finishedAtMs: now(),
        exitCode: null,
        outputTail: outcome.outputTail,
        metrics: {
          peakMemoryBytes: outcome.peakMemoryBytes,
          peakCpu: outcome.peakCpu,
          meanCpu: outcome.meanCpu
        }
      })
      deps.onFinished?.(job, outcome)
      settle(job)
    }
    void pump()
  }

  async function pump(): Promise<void> {
    if (pumping) {
      pumpAgain = true
      return
    }
    pumping = true
    try {
      do {
        pumpAgain = false
        const hasWaiting = [...jobs.values()].some((j) => j.status === 'waiting')
        if (!hasWaiting) {
          continue
        }
        const nowMs = now()
        const plan = await buildPlan(nowMs)
        for (const entry of plan) {
          if (entry.etaStartMs > nowMs) {
            continue
          }
          const job = jobs.get(entry.jobId)
          if (job?.status === 'waiting') {
            void execute(job, entry.host)
          }
        }
      } while (pumpAgain)
    } finally {
      pumping = false
    }
  }

  return {
    submit(input: SubmitInput): QueueJob {
      const job: QueueJob = {
        id: randomUUID().slice(0, 8),
        command: input.command,
        cwd: input.cwd,
        priority: input.priority ?? 0,
        hostPref: input.host ?? 'auto',
        status: 'waiting',
        host: null,
        hostLostCount: 0,
        queuedAtMs: now(),
        startedAtMs: null,
        finishedAtMs: null,
        exitCode: null,
        outputTail: '',
        metrics: null
      }
      jobs.set(job.id, job)
      void pump()
      return job
    },
    list: (): QueueJob[] => [...jobs.values()],
    plan: (): Promise<Plan> => buildPlan(now()),
    isMacReachable: (): Promise<boolean> => deps.executors.mac.isReachable().catch(() => false),
    listPinned: async (): Promise<PinnedSignature[]> => {
      await ensureHistoryLoaded()
      return history.listPinned?.() ?? []
    },
    releasePinned: async (signature: string): Promise<boolean> => {
      await ensureHistoryLoaded()
      const ok = (await history.releasePinned?.(signature)) ?? false
      if (ok) {
        void pump()
      }
      return ok
    },
    get: (id: string): QueueJob | undefined => jobs.get(id),
    cancel(id: string): boolean {
      const job = jobs.get(id)
      if (!job) {
        return false
      }
      if (job.status === 'running') {
        aborts.get(id)?.abort()
        return true
      }
      if (job.status === 'waiting') {
        Object.assign(job, { status: 'cancelled', finishedAtMs: now() })
        settle(job)
        return true
      }
      return false
    },
    /** Reordena só os que esperam, mexendo na prioridade (a ordem do planejador respeita prioridade). */
    move(id: string, to: MoveTo): boolean {
      const job = jobs.get(id)
      if (job?.status !== 'waiting') {
        return false
      }
      const others = [...jobs.values()].filter((j) => j.status === 'waiting' && j.id !== id)
      const prios = others.map((j) => j.priority)
      if (to === 'top') {
        job.priority = Math.max(job.priority, ...prios) + 1
      } else if (to === 'bottom') {
        job.priority = Math.min(job.priority, ...prios) - 1
      } else {
        job.priority += to === 'up' ? 1 : -1
      }
      void pump()
      return true
    },
    /** Resolve quando o job termina (ou já terminou). */
    wait: (id: string): Promise<void> =>
      new Promise((resolve) => {
        const job = jobs.get(id)
        if (!job || job.finishedAtMs !== null) {
          resolve()
          return
        }
        waiters.set(id, [...(waiters.get(id) ?? []), resolve])
      }),
    pump
  }
}

export type QueueService = ReturnType<typeof createQueueService>
