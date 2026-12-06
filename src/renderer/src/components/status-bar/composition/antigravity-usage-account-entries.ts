import type { AntigravityAccountState } from '../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import { antigravityAccountName } from '../../../../../shared/agent-accounts/antigravity/antigravity-account-label'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { InactiveAccountUsage } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { getOwnerInactiveAccounts } from '../accounts/owner-account-rows'
import type { OwnerUsageRateLimits } from '../usage/use-owner-usage-rate-limits'
import { SYSTEM_DEFAULT_USAGE_ACCOUNT_KEY } from '../usage/usage-account-sessions'
import type { UsageAccountEntry } from './status-bar-usage-chips'

function readingFor(
  inactive: readonly InactiveAccountUsage[],
  usageId: string | null
): Pick<UsageAccountEntry, 'reading' | 'isFetching'> {
  const found = usageId ? inactive.find((account) => account.accountId === usageId) : undefined
  return { reading: found?.rateLimits ?? null, isFetching: found?.isFetching === true }
}

export function antigravityUsageAccountEntries(
  state: AntigravityAccountState,
  ownerUsage: OwnerUsageRateLimits,
  settings: GlobalSettings | null,
  ownLoginLabel: string
): UsageAccountEntry[] {
  const inactive = getOwnerInactiveAccounts('antigravity', ownerUsage)
  const selectedId = state.activeAccountId ?? state.selectedAccountId
  const entries: UsageAccountEntry[] = state.accounts.map((account) => ({
    key: account.id,
    selected: account.id === selectedId,
    ...readingFor(inactive, account.id),
    name: {
      displayName:
        account.displayName ?? antigravityAccountName(settings?.accountNames, account.email),
      email: account.email
    },
    fallbackLabel: ownLoginLabel
  }))
  if (state.currentAccount && !entries.some((entry) => entry.selected)) {
    const email = state.currentAccount.email ?? state.currentAccount.lastKnownEmail ?? null
    entries.unshift({
      key: SYSTEM_DEFAULT_USAGE_ACCOUNT_KEY,
      selected: true,
      reading: null,
      isFetching: false,
      name: {
        displayName: antigravityAccountName(settings?.accountNames, email),
        email
      },
      fallbackLabel: email ? ownLoginLabel : 'Antigravity'
    })
  }
  return entries
}
