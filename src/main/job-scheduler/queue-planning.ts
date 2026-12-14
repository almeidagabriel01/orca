import os from 'node:os'
import type {
  HostCapacity,
  HostId,
  JobRecord,
  PinnedSignature,
  SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
import type { ExecMetrics, QueueJob } from '../../shared/job-scheduler/queue-job-types'
import type { JobHistoryStore } from './job-history-store'
import { lightLeases, lightRow, withoutLeased } from './lease-run'
import type { MoveTo, QueueServiceDeps } from './queue-service-types'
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
    exclusiveGroup: job.lease?.group ?? null,
    host: job.host ?? (job.hostPref === 'mac' ? 'mac' : 'vps'),
    memoryBytes: job.metrics?.peakMemoryBytes ?? null,
    ...(job.lease?.estimate ? { estimate: job.lease.estimate } : {}),
    ...(job.lease && !job.lease.macCapable ? { pinnedHost: 'vps' as const } : {}),
    ...(job.lease?.macCapable ? { macVetted: true } : {}),
    ...(job.hostPref === 'auto' ? {} : { pinnedHost: job.hostPref }),
    ...(job.manualRank === null ? {} : { manualRank: job.manualRank })
  }
}

/** Morte por sinal (earlyoom/OOM) chega sem exit code; cancelamento nem passa por aqui. */
export function exitCodeOf(outcome: { exitCode: number | null; signal: string | null }): {
  exitCode?: number
} {
  if (outcome.exitCode !== null) {
    return { exitCode: outcome.exitCode }
  }
  return outcome.signal ? { exitCode: outcome.signal === 'SIGKILL' ? 137 : 143 } : {}
}

/**
 * Aplica o movimento na ordem que o usuário vê e fixa a posição de todos os que esperam.
 * `to` número = índice absoluto (0-based) na ordem; `isProject` marca os de projeto prioritário, que vêm antes.
 */
export function reorderWaiting(
  jobs: QueueJob[],
  id: string,
  to: MoveTo | number,
  isProject: (job: QueueJob) => boolean = () => false
): { job: QueueJob; moved: MoveTo } {
  const order = jobs
    .filter((j) => j.status === 'waiting')
    .sort(
      (a, b) =>
        Number(isProject(b)) - Number(isProject(a)) ||
        (a.manualRank ?? Infinity) - (b.manualRank ?? Infinity) ||
        b.priority - a.priority ||
        a.queuedAtMs - b.queuedAtMs ||
        a.seq - b.seq
    )
  const from = order.findIndex((j) => j.id === id)
  const [job] = order.splice(from, 1)
  const target =
    typeof to === 'number' ? to : { top: 0, bottom: order.length, up: from - 1, down: from + 1 }[to]
  const index = Math.max(0, Math.min(order.length, target))
  order.splice(index, 0, job!)
  order.forEach((j, i) => {
    j.manualRank = i
  })
  const moved = typeof to === 'number' ? (index === 0 ? 'top' : index < from ? 'up' : 'down') : to
  return { job: job!, moved }
}

export const metricsOf = (outcome: ExecMetrics): ExecMetrics => ({
  peakMemoryBytes: outcome.peakMemoryBytes,
  peakCpu: outcome.peakCpu,
  meanCpu: outcome.meanCpu
})

/** `--priority` passa à frente de todo comum, mesmo do que espera há muito ou foi movido à mão. */
export function rankForPriority(jobs: QueueJob[]): number {
  const common = jobs
    .filter((j) => j.status === 'waiting' && j.manualRank !== null && j.priority <= 0)
    .map((j) => j.manualRank!)
  return common.length ? Math.min(...common) - 0.5 : 0
}

export const pinnedActions = (
  history: Pick<JobHistoryStore, 'listPinned' | 'releasePinned'>,
  loaded: () => Promise<unknown>,
  changed: () => void
) => ({
  listPinned: async (): Promise<PinnedSignature[]> => {
    await loaded()
    return history.listPinned()
  },
  releasePinned: async (signature: string): Promise<boolean> => {
    await loaded()
    const ok = await history.releasePinned(signature)
    if (ok) {
      changed()
    }
    return ok
  }
})

export const waitsForMac = (job: QueueJob): boolean =>
  job.status === 'waiting' && job.hostPref === 'mac'

/** Jobs desta fila mais os do script, já com prioridade de projeto e o estado do freio. */
export async function gatherPlanRecords(
  deps: Pick<QueueServiceDeps, 'externalJobs' | 'planInputs' | 'scheduler'>,
  nowMs: number,
  activeNative: QueueJob[]
): Promise<{
  records: JobRecord[]
  brakeFloor: number | null
  light: Set<string>
  settings: SchedulerSettings
  /** Jobs pesados do script rodando na VPS fora desta fila (contam no piso do freio). */
  scriptRunning: number
}> {
  const settings = deps.scheduler()
  const scripted = (await deps.externalJobs?.().catch(() => [])) ?? []
  // Antes do filtro: a linha do dono diz se a vaga pesa de verdade.
  const light = lightLeases(scripted, activeNative)
  const external = withoutLeased(scripted, activeNative)
  for (const row of external) {
    if (row.status === 'running' && row.host === 'vps' && lightRow(row)) {
      light.add(row.jobId)
    }
  }
  const native = activeNative.map(toJobRecord)
  const maxJobsFile = activeNative.find((job) => job.lease?.maxJobsFile)?.lease?.maxJobsFile
  const inputs = deps.planInputs
    ? await deps.planInputs(settings, nowMs, native, external, maxJobsFile)
    : { records: [...native, ...external], brakeFloor: null }
  const scriptRunning = external.filter(
    (r) => r.status === 'running' && r.host === 'vps' && !light.has(r.jobId)
  ).length
  return { settings, ...inputs, light, scriptRunning }
}
