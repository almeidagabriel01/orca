import { randomUUID } from 'node:crypto'
import type { HostId, SchedulerSettings } from '../../shared/job-scheduler/job-scheduler-types'
import type { HostPref, QueueJob } from '../../shared/job-scheduler/queue-job-types'
import type { ExecOutcome, Executor } from './executor-types'
import type { ExecutionSettings } from './execution-settings'

export type { HostPref, QueueJob, QueueJobStatus } from '../../shared/job-scheduler/queue-job-types'

export type SubmitInput = { command: string; cwd: string; priority?: number; host?: HostPref }
export type MoveTo = 'up' | 'down' | 'top' | 'bottom'

/** Decide quem começa e onde; o planejador do worker A entra aqui. Devolve na ordem de início. */
export type Planner = (input: {
  waiting: QueueJob[]
  freeSlots: Record<HostId, number>
  macReachable: boolean
  canOffload: (command: string) => boolean
}) => { jobId: string; host: HostId }[]

export type QueueServiceDeps = {
  executors: Record<HostId, Executor>
  execution: ExecutionSettings
  /** Lido a cada decisão, para valer o que o usuário editou. */
  scheduler: () => Pick<
    SchedulerSettings,
    'offloadEnabled' | 'offloadRules' | 'pinnedToVpsPatterns' | 'slotsPerHost'
  >
  /** Jobs do vps-heavy fora desta fila que já ocupam vagas da VPS. */
  externalRunning?: () => Promise<number>
  planner?: Planner
  onFinished?: (job: QueueJob, outcome: ExecOutcome) => void
  now?: () => number
}

const matchesAny = (patterns: string[], text: string): boolean =>
  patterns.some((pattern) => {
    try {
      return new RegExp(pattern, 'i').test(text)
    } catch {
      return false
    }
  })

/** Padrão: prioridade, depois chegada; só vai ao Mac quando a VPS está cheia e o Mac livre e alcançável. */
export const fifoPlanner: Planner = ({ waiting, freeSlots, macReachable, canOffload }) => {
  const free = { ...freeSlots }
  const starts: { jobId: string; host: HostId }[] = []
  const order = [...waiting].sort((a, b) => b.priority - a.priority || a.queuedAtMs - b.queuedAtMs)
  for (const job of order) {
    const candidates: HostId[] =
      job.hostPref === 'auto'
        ? ['vps', ...(macReachable && canOffload(job.command) ? (['mac'] as const) : [])]
        : [job.hostPref]
    const host = candidates.find((candidate) => free[candidate] > 0)
    if (host) {
      free[host] -= 1
      starts.push({ jobId: job.id, host })
    }
  }
  return starts
}

export function createQueueService(deps: QueueServiceDeps) {
  const now = deps.now ?? Date.now
  const jobs = new Map<string, QueueJob>()
  const aborts = new Map<string, AbortController>()
  const waiters = new Map<string, (() => void)[]>()
  const planner = deps.planner ?? fifoPlanner
  let pumping = false
  let pumpAgain = false

  const canOffload = (command: string): boolean => {
    const s = deps.scheduler()
    return (
      s.offloadEnabled &&
      !matchesAny(s.offloadRules.deny, command) &&
      !matchesAny(s.pinnedToVpsPatterns, command) &&
      matchesAny(s.offloadRules.allow, command)
    )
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
      // O Mac caiu no meio: o job nunca se perde; volta à frente da fila, fixo na VPS.
      Object.assign(job, {
        status: 'waiting',
        host: null,
        startedAtMs: null,
        hostPref: 'vps',
        hostLostCount: job.hostLostCount + 1
      })
    } else {
      const { durationMs: _d, outputTail, kind, ...metrics } = outcome
      Object.assign(job, {
        status:
          kind === 'cancelled'
            ? 'cancelled'
            : kind === 'exited' && outcome.exitCode === 0
              ? 'done'
              : 'failed',
        finishedAtMs: now(),
        exitCode: kind === 'exited' ? outcome.exitCode : null,
        outputTail,
        metrics: {
          peakMemoryBytes: metrics.peakMemoryBytes,
          peakCpu: metrics.peakCpu,
          meanCpu: metrics.meanCpu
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
        const all = [...jobs.values()]
        const waiting = all.filter((j) => j.status === 'waiting')
        if (waiting.length === 0) {
          continue
        }
        const slots = deps.scheduler().slotsPerHost
        const used = (host: HostId): number =>
          all.filter((j) => j.status === 'running' && j.host === host).length
        const external = (await deps.externalRunning?.().catch(() => 0)) ?? 0
        const macWanted =
          deps.scheduler().offloadEnabled || waiting.some((j) => j.hostPref === 'mac')
        const macReachable = macWanted && (await deps.executors.mac.isReachable())
        const starts = planner({
          waiting,
          freeSlots: {
            vps: Math.max(0, slots.vps - used('vps') - external),
            mac: macReachable ? Math.max(0, slots.mac - used('mac')) : 0
          },
          macReachable,
          canOffload
        })
        for (const start of starts) {
          const job = jobs.get(start.jobId)
          if (job?.status === 'waiting') {
            void execute(job, start.host)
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
