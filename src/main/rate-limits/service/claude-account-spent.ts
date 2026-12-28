import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../shared/agent-accounts/host-system-default-usage'
import {
  getObservedAccountUsage,
  type AccountUsageObservations
} from '../../../shared/agent-usage/rate-limits/account-usage-observations'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'

/** True when the reading's 5-hour or weekly window is spent until a reset still ahead. */
export function isReadingSpent(limits: ProviderRateLimits | null, now: number): boolean {
  return [limits?.session, limits?.weekly].some(
    (window) =>
      window != null &&
      window.usedPercent >= 100 &&
      window.resetsAt !== null &&
      window.resetsAt > now
  )
}

/** Whether an account's last reading, selected on the host or not, hit its limit; null is the host's own login. */
export function isAccountSpent(
  observations: AccountUsageObservations<ProviderRateLimits>,
  agent: 'claude' | 'codex',
  accountId: string | null,
  now: number
): boolean {
  // The host's own login is read under its usage id while another account is selected.
  const slots = accountId === null ? [null, HOST_SYSTEM_DEFAULT_USAGE_IDS[agent]] : [accountId]
  return slots.some((slot) =>
    isReadingSpent(
      getObservedAccountUsage(observations, { accountId: slot, runtime: 'host', wslDistro: null }),
      now
    )
  )
}
