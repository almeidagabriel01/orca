import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'

/** True when the reading's 5-hour or weekly window is spent until a reset still ahead. */
export function isAccountReadingSpent(
  limits: ProviderRateLimits | undefined,
  now: number
): boolean {
  return [limits?.session, limits?.weekly].some(
    (window) =>
      window != null &&
      window.usedPercent >= 100 &&
      window.resetsAt !== null &&
      window.resetsAt > now
  )
}
