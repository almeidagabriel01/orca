import type { Translate } from '@/i18n/use-translate'
import type { GlobalSettings } from '#shared/settings/global-settings-types'
import type { ProviderRateLimits } from '#shared/agent-usage/rate-limits/rate-limit-types'
import type { OwnerUsageRateLimits } from '../usage/use-owner-usage-rate-limits'
import { useNineRouterUsage } from '../usage/use-nine-router-usage'
import { buildStatusBarUsageChips } from './status-bar-controller-chips'
import { useLocalUsageAccountRosters } from '@/runtime/provider-accounts/observations/use-local-usage-account-rosters'
import { useStatusBarUsagePreferences } from './use-status-bar-usage-preferences'
import { useUsageLimitAlerts } from './use-usage-limit-alerts'

/** The fork's usage bar hooks: saved preferences, this device's rosters, low-usage alerts and 9router. */
export function useStatusBarForkUsage(
  ownerUsage: OwnerUsageRateLimits,
  localOwnerVisible: boolean
) {
  const preferences = useStatusBarUsagePreferences()
  // Why always: the rosters carry this device's logins (System default's email included), which
  // name each chip and tie this device's agents to another host's chip of the same login.
  const localRosters = useLocalUsageAccountRosters(true)
  useUsageLimitAlerts(ownerUsage, localRosters)
  // Why local owners only: 9router runs on this machine (or its tunnel), not on a remote host.
  const nineRouter = useNineRouterUsage(localOwnerVisible)
  return { preferences, localRosters, nineRouter }
}

/** The usage bar's per-account chips and the fork state the bar reads. */
export function forkUsageChips(
  fork: ReturnType<typeof useStatusBarForkUsage>,
  usage: {
    ownerUsage: OwnerUsageRateLimits
    settings: GlobalSettings | null
    rosterProviders: readonly ProviderRateLimits[]
    t: Translate
  }
) {
  const { preferences, localRosters, nineRouter } = fork
  const chips = buildStatusBarUsageChips({ ...usage, localRosters, nineRouter }, preferences)
  return { localRosters, nineRouter, ...chips, ...preferences }
}
