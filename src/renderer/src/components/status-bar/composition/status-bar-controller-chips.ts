import type { Translate } from '@/i18n/use-translate'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { OwnerUsageRateLimits } from '../usage/use-owner-usage-rate-limits'
import type { NineRouterReading } from '../usage/use-nine-router-usage'
import { getOwnerUsageRowChips } from './status-bar-usage-chips'
import { rememberAccountReadings } from './usage-account-memory'
import { applyNineRouterReadings, describeNineRouterAccount } from './nine-router-usage-chips'

type OwnerUsageRowChipsArgs = Parameters<typeof getOwnerUsageRowChips>[0]

/** The usage bar's chips: one per account, with remembered and 9router readings filling gaps. */
export function buildStatusBarUsageChips(
  args: {
    ownerUsage: OwnerUsageRateLimits
    settings: GlobalSettings | null
    rosterProviders: readonly ProviderRateLimits[]
    localRosters: OwnerUsageRowChipsArgs['localRosters']
    nineRouter: NineRouterReading | null
    t: Translate
  },
  preferences: {
    statusBarUsageAccounts: OwnerUsageRowChipsArgs['accounts']
    statusBarUsageOrder?: readonly string[]
  }
): ReturnType<typeof getOwnerUsageRowChips> {
  const { ownerUsage, settings, t } = args
  const ownerChips = getOwnerUsageRowChips({
    ownerUsage,
    settings,
    providers: args.rosterProviders,
    accounts: preferences.statusBarUsageAccounts,
    order: preferences.statusBarUsageOrder,
    localRosters: args.localRosters,
    t
  })
  // Why: usage belongs to the account, not the host; another host's reading fills this host's gap.
  const usageChips = applyNineRouterReadings(
    rememberAccountReadings(ownerChips.usageChips, ownerUsage.remoteOwner?.label, t),
    args.nineRouter,
    settings?.nineRouterUsageForAccounts !== false,
    (account, ceiling) => describeNineRouterAccount(account, ceiling, t),
    settings?.nineRouterAccountAliases
  )
  return { usageChips, hasSavedAccounts: ownerChips.hasSavedAccounts }
}
