import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { clampUsedPercent } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import { isSpendWithoutLimit } from '../../../../../shared/agent-usage/display/usage-provider-windows'

const CAP_THRESHOLD_PERCENT = 99.5

function isExtraUsageActive(p: ProviderRateLimits): boolean {
  if (
    !p.extraUsage ||
    !p.extraUsage.enabled ||
    (p.extraUsage.unit === 'currency' &&
      (p.extraUsage.balance === null || p.extraUsage.balance <= 0))
  ) {
    return false
  }
  return [p.session, p.weekly, p.monthly, p.fableWeekly].some(
    (w) => w != null && clampUsedPercent(w.usedPercent) >= CAP_THRESHOLD_PERCENT
  )
}

/** Whether a chip adds the extra-usage balance or spend after its windows. */
export function isExtraUsageShown(p: ProviderRateLimits, hasWindows: boolean): boolean {
  return isExtraUsageActive(p) || (hasWindows && isSpendWithoutLimit(p.extraUsage))
}
