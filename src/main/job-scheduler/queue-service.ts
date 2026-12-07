import { randomUUID } from 'node:crypto'
import type {
  HostCapacity,
  HostId,
  JobRecord,
  PinnedSignature,
  Plan,
  SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
import type { HostPref, QueueJob } from '../../shared/job-scheduler/queue-job-types'
import type { ExecOutcome, Executor } from './executor-types'
import { classifyFailure, isEnvironmentFailure } from './failure-classifier'
import type { JobHistoryStore } from './job-history-store'
import { planJobs } from './job-planner'
import { defaultHostCapacity, toJobRecord } from './queue-planning'

export type { HostPref, QueueJob, QueueJobStatus } from '../../shared/job-scheduler/queue-job-types'
export type HistoryStore = Pick<
  JobHistoryStore,
  'load' | 'get' | 'record' | 'listPinned' | 'releasePinned'
>

export type SubmitInput = { command: string; cwd: string; priority?: number; host?: HostPref }
export type MoveTo = 'up' | 'down' | 'top' | 'bottom'

export type QueueServiceDeps = {
  executors: Record<HostId, Executor>
  /** Lido a cada decisão, para valer o que o usuário editou nas configurações. */
  scheduler: () => SchedulerSettings
  history: HistoryStore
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
  const history = deps.history
  const capacityOf = deps.hostCapacity ?? defaultHostCapacity
  const jobs = new Map<string, QueueJob>()
  const aborts = new Map<string, AbortController>()
  const waiters = new Map<string, (() => void)[]>()
  let historyLoaded: Promise<unknown> | null = null
  let pumping = false
  let pumpAgain = false
  let replan: ReturnType<typeof setTimeout> | null = null
  let sequence = 0

  const ensureHistoryLoaded = (): Promise<unknown> => {
    historyLoaded ??= history.load().catch(() => history.get())
    return historyLoaded
  }

  const trimFinished = (): void => {
    const finished = [...jobs.values()].filter((j) => j.finishedAtMs !== null)
    for (const old of finished.slice(
      0,
      Math.max(0, finished.length - deps.scheduler().finishedJobsKept)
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
    return planJobs(records, [vpsCap, macCap], history.get(), settings, nowMs)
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
    if (replan) {
      clearTimeout(replan)
      replan = null
    }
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
      // Vaga e memória também mudam por fora (jobs do vps-heavy): sem evento, olha de novo.
      if ([...jobs.values()].some((j) => j.status === 'waiting')) {
        replan ??= setTimeout(() => {
          replan = null
          void pump()
        }, deps.scheduler().replanIntervalMs)
        replan.unref?.()
      }
    }
  }

  return {
    submit(input: SubmitInput): QueueJob {
      const job: QueueJob = {
        id: randomUUID().slice(0, 8),
        seq: ++sequence,
        manualRank: null,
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
      return history.listPinned()
    },
    releasePinned: async (signature: string): Promise<boolean> => {
      await ensureHistoryLoaded()
      const ok = await history.releasePinned(signature)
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
    /** Reordena só os que esperam, na ordem que o usuário vê. */
    move(id: string, to: MoveTo): boolean {
      if (jobs.get(id)?.status !== 'waiting') {
        return false
      }
      const order = [...jobs.values()]
        .filter((j) => j.status === 'waiting')
        .sort(
          (a, b) =>
            (a.manualRank ?? Infinity) - (b.manualRank ?? Infinity) ||
            b.priority - a.priority ||
            a.queuedAtMs - b.queuedAtMs ||
            a.seq - b.seq
        )
      const from = order.findIndex((j) => j.id === id)
      const [job] = order.splice(from, 1)
      const target = { top: 0, bottom: order.length, up: from - 1, down: from + 1 }[to]
      order.splice(Math.max(0, Math.min(order.length, target)), 0, job!)
      order.forEach((j, index) => {
        j.manualRank = index
      })
      void pump()
      return true
    },
    /** "Rodar agora": começa já, por cima das vagas. */
    runNow(id: string): boolean {
      const job = jobs.get(id)
      if (job?.status !== 'waiting') {
        return false
      }
      void execute(job, job.hostPref === 'mac' ? 'mac' : 'vps')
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
