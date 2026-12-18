import { randomUUID } from 'node:crypto'
import type { HostId, Plan } from '../../shared/job-scheduler/job-scheduler-types'
import type { QueueJob } from '../../shared/job-scheduler/queue-job-types'
import type { QueueServiceDeps, SubmitInput, MoveTo } from './queue-service-types'
import { classifyFailure, isEnvironmentFailure } from './failure-classifier'
import { createLeaseBook, type LeaseResult } from './lease-run'
import { planJobs } from './job-planner'
import { admitShortJobs, withoutMacBound } from './short-lane'
import { createCpuBusyMeter, leasePlanning, tuneLeases } from './lease-tuning'
import {
  defaultHostCapacity,
  exitCodeOf,
  metricsOf,
  pinnedActions,
  gatherPlanRecords,
  rankForPriority,
  waitsForMac,
  reorderWaiting
} from './queue-planning'

export type { HostPref, QueueJob, QueueJobStatus } from '../../shared/job-scheduler/queue-job-types'
export type { HistoryStore, MoveTo, QueueServiceDeps, SubmitInput } from './queue-service-types'

export function createQueueService(deps: QueueServiceDeps) {
  const now = deps.now ?? Date.now
  const history = deps.history
  const capacityOf = deps.hostCapacity ?? defaultHostCapacity
  const jobs = new Map<string, QueueJob>()
  const aborts = new Map<string, AbortController>()
  const waiters = new Map<string, (() => void)[]>()
  const leases = createLeaseBook(deps.leaseProcess, () => deps.scheduler().metricsIntervalMs)
  let historyLoaded: Promise<unknown> | null = null
  let pumping: Promise<void> | null = null
  let pumpAgain = false
  let replan: ReturnType<typeof setTimeout> | null = null
  let sequence = 0
  const cpuBusy = deps.cpuBusy ?? createCpuBusyMeter()
  let leaseMax: number | null = null
  /** Jobs de projeto com prioridade no último plano (inclui a com validade). */
  let top = new Set<string>()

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

  const cancelWaiting = (job: QueueJob): void => {
    Object.assign(job, { status: 'cancelled', finishedAtMs: now() })
    settle(job)
  }

  async function buildPlan(nowMs: number, admitShort = false): Promise<Plan> {
    await ensureHistoryLoaded()
    const activeNative = [...jobs.values()].filter(
      (j) => j.status === 'running' || j.status === 'waiting'
    )
    const inputs = await gatherPlanRecords(deps, nowMs, activeNative)
    const { records, brakeFloor, light, settings, scriptRunning } = inputs
    top = new Set(records.flatMap((r) => (r.projectPriority ? [r.jobId] : [])))
    if (records.length === 0) {
      return []
    }
    const capacity = await capacityOf('vps', true, settings)
    if (admitShort && brakeFloor === null) {
      const reach = () => deps.executors.mac.isReachable()
      const shorts = await withoutMacBound(activeNative, records, history.get(), settings, reach)
      admitShortJobs(shorts, records, capacity.freeMemoryBytes, settings, top, execute)
    }
    const macWanted = settings.offloadEnabled || activeNative.some(waitsForMac)
    const macReachable = macWanted && (await deps.executors.mac.isReachable().catch(() => false))
    const { vpsCap, planning, own, auto, tuning } = await leasePlanning(
      capacity,
      settings,
      activeNative,
      cpuBusy,
      brakeFloor,
      { light, nowMs, scriptRunning }
    )
    const caps = [vpsCap, await capacityOf('mac', macReachable, settings)]
    const { limits, autoMax } = tuneLeases(history, caps, records, planning, own, auto, {
      prev: leaseMax,
      brakeFloor,
      tuning
    })
    leaseMax = autoMax
    return planJobs(records, caps, history.get(), planning, nowMs, limits)
  }

  async function execute(job: QueueJob, host: HostId): Promise<void> {
    const abort = new AbortController()
    aborts.set(job.id, abort)
    Object.assign(job, { status: 'running', host, startedAtMs: now() })
    const outcome = job.lease
      ? await leases.run(job, abort.signal)
      : await deps.executors[host].run(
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
          ...exitCodeOf(outcome),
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
          metrics: metricsOf(outcome)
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
        metrics: metricsOf(outcome)
      })
      deps.onFinished?.(job, outcome)
      settle(job)
    }
    void pump()
  }

  function pump(): Promise<void> {
    pumpAgain = true
    pumping ??= Promise.resolve().then(drain)
    return pumping
  }

  async function drain(): Promise<void> {
    if (replan) {
      clearTimeout(replan)
      replan = null
    }
    try {
      do {
        pumpAgain = false
        for (const job of leases.orphaned(jobs.values())) {
          cancelWaiting(job)
        }
        const hasWaiting = [...jobs.values()].some((j) => j.status === 'waiting')
        if (!hasWaiting) {
          continue
        }
        const nowMs = now()
        const plan = await buildPlan(nowMs, true)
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
      pumping = null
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
        queuedAtMs: Math.min(now(), input.lease?.queuedAtMs ?? now()),
        startedAtMs: null,
        finishedAtMs: null,
        exitCode: null,
        outputTail: '',
        metrics: null,
        ...(input.lease ? { lease: input.lease } : {})
      }
      if (job.lease && job.priority > 0) {
        job.manualRank = rankForPriority([...jobs.values()])
      }
      jobs.set(job.id, job)
      // Exclusivo, medição e faixa rápida: quem barra é o script, com as vagas dele.
      if (job.lease?.immediate) {
        void execute(job, 'vps')
      }
      void pump()
      return job
    },
    list: (): QueueJob[] => [...jobs.values()],
    plan: (): Promise<Plan> => buildPlan(now()),
    /** Máximo automático em vigor para as vagas do script; null = fixo. */
    autoMax: (): number | null => leaseMax,
    isMacReachable: (): Promise<boolean> => deps.executors.mac.isReachable().catch(() => false),
    ...pinnedActions(history, ensureHistoryLoaded, () => void pump()),
    get: (id: string): QueueJob | undefined => jobs.get(id),
    /** O dono terminou o comando, ou desistiu da vaga (sem resultado); nunca sinaliza o dono. */
    release(id: string, result: LeaseResult | null): boolean {
      const job = jobs.get(id)
      if (job?.lease && job.status === 'waiting') {
        cancelWaiting(job)
        return true
      }
      return leases.release(id, result)
    },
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
        cancelWaiting(job)
        return true
      }
      return false
    },
    /** Reordena só os que esperam, na ordem que o usuário vê. */
    move(id: string, to: MoveTo | number): boolean {
      if (jobs.get(id)?.status !== 'waiting') {
        return false
      }
      const { job, moved } = reorderWaiting([...jobs.values()], id, to, (j) => top.has(j.id))
      void history.feedback(job.command, job.cwd, moved).catch(() => undefined)
      void pump()
      return true
    },
    /** "Rodar agora": começa já, por cima das vagas. */
    runNow(id: string): boolean {
      const job = jobs.get(id)
      if (job?.status !== 'waiting') {
        return false
      }
      void history.feedback(job.command, job.cwd, 'run-now').catch(() => undefined)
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
