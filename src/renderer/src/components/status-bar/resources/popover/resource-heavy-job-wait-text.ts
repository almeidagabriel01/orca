import type { Translate } from '@/i18n/use-translate'
import type {
  HeavyCommandJob,
  HeavyJobWait,
  HeavyQueueCapacity
} from '../../../../../../shared/diagnostics/process-stats-types'
import { formatElapsed } from './resource-session-processes'
import { formatMemoryCompact } from './resource-usage-metrics'

const MIB = 1024 * 1024

const megabytes = (mb: number): string => formatMemoryCompact(mb * MIB, 'capacity')

function waitText(wait: HeavyJobWait, dedupeOf: number | null | undefined, t: Translate): string {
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
    dedupe: () => {
      const leader = wait.pid ?? dedupeOf
      return leader
        ? t(
            'resourceManager.heavyQueue.wait.dedupe',
            'Same command as #{{value0}}; will reuse its result',
            { value0: leader }
          )
        : t(
            'resourceManager.heavyQueue.wait.dedupeShort',
            'Same command already queued; will reuse its result'
          )
    }
  }
  return texts[wait.code]()
}

/** Why a waiting job has not started; null when the host's script does not say. */
export function heavyJobWaitText(job: HeavyCommandJob, t: Translate): string | null {
  if (job.wait) {
    return waitText(job.wait, job.dedupeOf, t)
  }
  return job.reason ?? null
}

/** The eta column's tooltip: what the eta means and what the script expects the command to use. */
export function heavyJobEtaTooltip(job: HeavyCommandJob, eta: string, t: Translate): string {
  const when =
    job.status === 'running'
      ? t('resourceManager.heavyQueue.etaFinish', 'Should finish in {{value0}}', { value0: eta })
      : t('resourceManager.heavyQueue.etaStart', 'Should start in {{value0}}', { value0: eta })
  const { estimate } = job
  if (!estimate) {
    return when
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
    estimate.samples > 0
      ? t('resourceManager.heavyQueue.estimateRuns', 'learned from {{value0}} runs', {
          value0: estimate.samples
        })
      : t('resourceManager.heavyQueue.estimateGuess', 'a default guess')
  return `${when}. ${usage}, ${basis}.`
}

/** The queue header's compact capacity: memory left for new jobs (as the waits count it) and busy cores against the limit. */
export function heavyQueueCapacityText(capacity: HeavyQueueCapacity, t: Translate): string {
  const freeMB = capacity.memAvailMB - capacity.marginMB - capacity.reservedMB
  return t('resourceManager.heavyQueue.capacity', '{{value0}} free · CPU {{value1}}/{{value2}}', {
    value0: megabytes(Math.max(0, freeMB)),
    value1: capacity.cpuBusy.toFixed(1),
    value2: Number(capacity.maxCpu.toFixed(1))
  })
}
