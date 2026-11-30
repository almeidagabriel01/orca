import type {
  HeavyCommandJob,
  HeavyQueueCapacity
} from '../../../../../../shared/diagnostics/process-stats-types'
import { heavyMoveTargets, type HeavyMoveHost } from './resource-heavy-job-move'
import { heavyJobRouteKey, type HeavyJobRoute } from './resource-heavy-job-route'

// Why: a simulator, emulator or device belongs to one machine; such jobs never move and lock their host.
export const DEVICE_BOUND_COMMAND =
  /emulator|simctl|simulator|xcrun|maestro|detox|xcodebuild|android:run|(?<![a-z])(adb|ios)(?![a-z])/i

const MIN_WAIT_MS = 90_000
export const OVERFLOW_RETRY_MS = 5 * 60_000
const DEFAULT_MEM_MB = 2000
const DEFAULT_CPU = 1.5
const OVERFLOW_WAITS = new Set(['memory', 'cpu', 'cap'])

// Why the optional freeMB: older scripts report only its parts.
function freeMB(host: HeavyMoveHost): number {
  const capacity: (HeavyQueueCapacity & { freeMB?: number }) | null | undefined =
    host.queue.capacity
  return capacity
    ? (capacity.freeMB ?? capacity.memAvailMB - capacity.marginMB - capacity.reservedMB)
    : -1
}

function isCandidate(source: HeavyMoveHost, job: HeavyCommandJob): boolean {
  return (
    job.status === 'waiting' &&
    !job.movedFrom &&
    !job.direct &&
    job.watch === undefined && // a hold slot: its work is another process tree
    Boolean(job.argv && job.workspace) &&
    source.queue.readAt - job.queuedAt >= MIN_WAIT_MS &&
    OVERFLOW_WAITS.has(job.wait?.code ?? '') &&
    !DEVICE_BOUND_COMMAND.test(job.command)
  )
}

function fits(target: HeavyMoveHost, job: HeavyCommandJob): boolean {
  const capacity = target.queue.capacity
  if (!capacity) {
    return false
  }
  const jobs = target.queue.jobs
  const running = jobs.filter((row) => row.status === 'running')
  return (
    freeMB(target) >= (job.estimate?.memMB ?? DEFAULT_MEM_MB) &&
    capacity.cpuBusy + (job.estimate?.cpu ?? DEFAULT_CPU) <= capacity.maxCpu &&
    running.filter((row) => !row.idle).length < capacity.cap &&
    !jobs.some((row) => row.status === 'waiting') &&
    !running.some((row) => DEVICE_BOUND_COMMAND.test(row.command))
  )
}

/**
 * Waiting jobs stuck on a full host, each sent to the idle host with most free memory.
 * At most one per source and one per target per poll; retryAt (client ms) skips recent tries.
 * busyHostIds: hosts in a move still in flight, whose samples do not show it yet.
 */
export function pickOverflowRoutes(
  hosts: readonly HeavyMoveHost[],
  now: number,
  retryAt: ReadonlyMap<string, number>,
  busyHostIds: ReadonlySet<string> = new Set()
): HeavyJobRoute[] {
  const routes: HeavyJobRoute[] = []
  const usedTargets = new Set(busyHostIds)
  for (const source of hosts) {
    if (busyHostIds.has(source.id)) {
      continue
    }
    const targets = heavyMoveTargets(source.id, hosts).filter((host) => !usedTargets.has(host.id))
    for (const job of source.queue.jobs) {
      const key = heavyJobRouteKey(source.id, job)
      if ((retryAt.get(key) ?? 0) > now || !isCandidate(source, job)) {
        continue
      }
      const target = targets
        .filter((host) => fits(host, job))
        .sort((a, b) => freeMB(b) - freeMB(a))[0]
      if (target) {
        routes.push({ key, source, target, job })
        usedTargets.add(target.id)
        break
      }
    }
  }
  return routes
}
