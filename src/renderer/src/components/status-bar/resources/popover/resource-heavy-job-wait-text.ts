import type { Translate } from '@/i18n/use-translate'
import type { HeavyQueueRow } from './resource-heavy-queue-view'
import type {
  HeavyCommandJob,
  HeavyJobWait,
  HeavyQueueCapacity
} from '../../../../../../shared/diagnostics/process-stats-types'
import type { HostCpuCores } from '../../host-connections/runtime-host-resources'
import { formatCores } from './resource-host-cpu-cores'
import { formatElapsed } from './resource-session-processes'
import { formatMemoryCompact } from './resource-usage-metrics'

const MIB = 1024 * 1024

const megabytes = (mb: number): string => formatMemoryCompact(mb * MIB, 'capacity')

function waitText(wait: HeavyJobWait, leader: string | null, t: Translate): string {
  const texts: Record<HeavyJobWait['code'], () => string> = {
    memory: () =>
      wait.needMB !== undefined && wait.freeMB !== undefined
        ? t('resourceManager.heavyQueue.wait.memory', 'Needs {{value0}}, {{value1}} free', {
            value0: megabytes(wait.needMB),
            value1: megabytes(wait.freeMB)
          })
        : t('resourceManager.heavyQueue.wait.memoryShort', 'Waiting for free memory'),
    cpu: () =>
      wait.load !== undefined && wait.maxLoad !== undefined
        ? t('resourceManager.heavyQueue.wait.cpu', 'CPU busy ({{value0}} / {{value1}})', {
            value0: wait.load.toFixed(1),
            value1: wait.maxLoad.toFixed(1)
          })
        : t('resourceManager.heavyQueue.wait.cpuShort', 'CPU busy'),
    cap: () => t('resourceManager.heavyQueue.wait.cap', 'Queue at its limit'),
    exclusive: () => t('resourceManager.heavyQueue.wait.exclusive', 'Behind exclusive job'),
    group: () => t('resourceManager.heavyQueue.wait.group', 'Same group running'),
    order: () => t('resourceManager.heavyQueue.wait.order', 'Waiting for its turn'),
    strict: () =>
      t('resourceManager.heavyQueue.wait.strict', 'Measurement waits for an empty queue'),
    lock: () =>
      wait.path
        ? t('resourceManager.heavyQueue.wait.lock', 'Waiting for lock {{value0}}', {
            value0: wait.path
          })
        : t('resourceManager.heavyQueue.wait.lockShort', 'Waiting for an external lock'),
    dedupe: () =>
      leader
        ? t(
            'resourceManager.heavyQueue.wait.dedupe',
            'Same command as {{value0}}; will reuse its result',
            {
              value0: leader
            }
          )
        : t(
            'resourceManager.heavyQueue.wait.dedupeShort',
            'Same command already queued; will reuse its result'
          )
  }
  return texts[wait.code]()
}

function leaderLabel(leader: NonNullable<HeavyQueueRow['leader']>, t: Translate): string {
  const where =
    leader.slot !== null
      ? t('resourceManager.heavyQueue.slot', 'Slot {{value0}}', {
          value0: leader.slot
        })
      : leader.position !== null
        ? t('resourceManager.heavyQueue.position', '#{{value0}}', {
            value0: leader.position
          })
        : null
  return where ? `${where} · ${leader.place}` : leader.place
}

/** The eta as a visible label: time left while running, time to start while waiting. */
export function heavyJobEtaLabel(job: HeavyCommandJob, eta: string, t: Translate): string {
  return job.status === 'running'
    ? t('resourceManager.heavyQueue.etaLeft', '{{value0}} left', {
        value0: eta
      })
    : t('resourceManager.heavyQueue.etaStarts', 'starts {{value0}}', {
        value0: eta
      })
}

/** Why a waiting job has not started; null when the host's script does not say. */
export function heavyJobWaitText(row: HeavyQueueRow, t: Translate): string | null {
  const { job } = row
  if (job.wait) {
    return waitText(job.wait, row.leader ? leaderLabel(row.leader, t) : null, t)
  }
  return job.reason ?? job.scheduler?.reason ?? null
}

function schedulerEstimateOriginText(
  scheduler: NonNullable<HeavyCommandJob['scheduler']>,
  t: Translate
): string {
  const confidence =
    scheduler.confidence === 'high'
      ? t('resourceManager.heavyQueue.confidenceHigh', 'high')
      : scheduler.confidence === 'medium'
        ? t('resourceManager.heavyQueue.confidenceMedium', 'medium')
        : t('resourceManager.heavyQueue.confidenceLow', 'low')
  return scheduler.source === 'history'
    ? t(
        'resourceManager.heavyQueue.etaOriginHistory',
        'Estimate from history ({{value0}} confidence)',
        { value0: confidence }
      )
    : t('resourceManager.heavyQueue.etaOriginDefault', 'Default estimate ({{value0}} confidence)', {
        value0: confidence
      })
}

/** The eta column's tooltip: what the eta means, estimate origin and expected resource use. */
export function heavyJobEtaTooltip(job: HeavyCommandJob, eta: string, t: Translate): string {
  const when =
    job.status === 'running'
      ? t('resourceManager.heavyQueue.etaFinish', 'Should finish in {{value0}}', { value0: eta })
      : t('resourceManager.heavyQueue.etaStart', 'Should start in {{value0}}', {
          value0: eta
        })
  const origin = job.scheduler ? schedulerEstimateOriginText(job.scheduler, t) : null
  const { estimate } = job
  if (!estimate) {
    return origin ? `${when}. ${origin}.` : when
  }
  const usage = t(
    'resourceManager.heavyQueue.estimate',
    'Usually takes {{value0}} and uses {{value1}} and {{value2}} cores',
    {
      value0: formatElapsed(estimate.durationS * 1000),
      value1: megabytes(estimate.memMB),
      value2: Number(estimate.cpu.toFixed(1))
    }
  )
  const basis =
    origin ??
    (estimate.samples > 0
      ? t('resourceManager.heavyQueue.estimateRuns', 'learned from {{value0}} runs', {
          value0: estimate.samples
        })
      : t('resourceManager.heavyQueue.estimateGuess', 'a default guess'))
  return `${when}. ${usage} · ${basis}.`
}

/** Total time until the queue empties, from the jobs' own estimates; null when none has one. */
export function heavyQueueTotalEtaMs(jobs: readonly HeavyCommandJob[]): number | null {
  let end: number | null = null
  for (const job of jobs) {
    if (job.status === 'moved' || job.etaS == null) {
      continue
    }
    const own = job.status === 'waiting' ? (job.estimate?.durationS ?? 0) : 0
    end = Math.max(end ?? 0, (job.etaS + own) * 1000)
  }
  return end
}

/** The queue header's capacity: memory left for new jobs (as the waits count it), low below 1 GB, and busy cores against the limit. */
export function heavyQueueCapacityParts(
  capacity: HeavyQueueCapacity,
  t: Translate,
  hostCores?: HostCpuCores
): { free: string; low: boolean; cpu: string } {
  const freeMB = Math.max(0, capacity.memAvailMB - capacity.marginMB - capacity.reservedMB)
  return {
    free: t('resourceManager.heavyQueue.capacityFree', '{{value0}} free', {
      value0: megabytes(freeMB)
    }),
    low: freeMB < 1024,
    // Why: when the host card reads in cores, this line must not read on another base.
    cpu: hostCores
      ? t('resourceManager.heavyQueue.coresInUse', '{{value0}} cores in use', {
          value0: formatCores(hostCores.used)
        })
      : t('resourceManager.heavyQueue.capacityCpu', 'CPU {{value0}}/{{value1}}', {
          value0: capacity.cpuBusy.toFixed(1),
          value1: Number(capacity.maxCpu.toFixed(1))
        })
  }
}

/** Why a waiting row shows the hourglass instead of a drag handle. */
export function fixedPlaceText(row: HeavyQueueRow, t: Translate): string {
  return row.can.startNow
    ? t('resourceManager.heavyQueue.fixedAlone', 'Nothing else in this line to swap places with.')
    : row.can.remove
      ? t(
          'resourceManager.heavyQueue.fixedOwnLine',
          'Takes its turn outside the queue order (fast lane or flock), so it cannot be moved.'
        )
      : t(
          'resourceManager.heavyQueue.fixedNoControls',
          'The queue is not answering. Moving returns with its next answer.'
        )
}
