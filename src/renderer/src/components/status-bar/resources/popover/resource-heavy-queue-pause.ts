import type { Translate } from '@/i18n/use-translate'
import type { HeavyQueueAction } from '../../../../../../shared/rpc-contract/diagnostics-params'
import type { HeavyCommandJob } from '../../../../../../shared/diagnostics/process-stats-types'

/** Who paused a running job, and what it still holds. */
export function pausedText(job: HeavyCommandJob, t: Translate): string {
  const { frozen } = job
  return frozen
    ? `${whoPaused(job, t)}. ${t(
        'resourceManager.heavyQueue.stillHolds',
        'Still holds {{value0}} MB ({{value1}} MB in swap)',
        { value0: frozen.memMB, value1: frozen.swapMB }
      )}`
    : whoPaused(job, t)
}

function whoPaused(job: HeavyCommandJob, t: Translate): string {
  if (job.pausedBy === 'dono') {
    return t(
      'resourceManager.heavyQueue.pausedByOwner',
      'Paused by you; stays paused until you resume it'
    )
  }
  if (job.pausedBy === 'prioridade') {
    return t(
      'resourceManager.heavyQueue.pausedByPriority',
      'Paused so the priority project runs; resumes when it is done'
    )
  }
  if (job.pausedBy === 'externo') {
    return t(
      'resourceManager.heavyQueue.pausedExternally',
      'Paused from outside (kill -STOP); resume it here'
    )
  }
  return t(
    'resourceManager.heavyQueue.pausedByBrake',
    'Paused by the overload brake ({{value0}}); resumes on its own',
    { value0: job.pauseWhy ?? '' }
  )
}

/** The pause or resume control for a running row, with its failure message. */
export function pauseToggle(
  job: HeavyCommandJob,
  t: Translate
): { action: HeavyQueueAction; failure: (message: string) => string } {
  const resume = Boolean(job.pausedAt)
  return {
    action: { action: resume ? 'resume' : 'pause', pid: job.pid },
    failure: (message) =>
      resume
        ? t('resourceManager.heavyQueue.resumeFailed', "Couldn't resume it. {{value0}}", {
            value0: message
          })
        : t('resourceManager.heavyQueue.pauseFailed', "Couldn't pause it. {{value0}}", {
            value0: message
          })
  }
}
