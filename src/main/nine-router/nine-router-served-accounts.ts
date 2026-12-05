import { matchNineRouterAccounts } from '../../shared/nine-router/nine-router-account-match'
import { nineRouterAccountAliasKey } from '../../shared/nine-router/nine-router-settings'
import { getAccountDisplayName } from '../../shared/agent-accounts/managed-account-display-names'
import { resolveAccountName } from '../../shared/agent-accounts/account-names'
import type { ClaudeManagedAccount } from '../../shared/agent-accounts/managed-account-types'
import type { NineRouterAccount } from '../../shared/nine-router/nine-router-contract'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'

type Served = { accounts: NineRouterAccount[]; expiresAt: number }

let served: Served = { accounts: [], expiresAt: 0 }

/** Remember which accounts the last summary carried windows for; stale once the readings stop. */
export function recordNineRouterServed(
  accounts: readonly NineRouterAccount[],
  now: number,
  ttlMs: number
): void {
  served = {
    accounts: accounts.filter((a) => a.window5h !== null || a.window7d !== null),
    expiresAt: now + ttlMs
  }
}

export function forgetNineRouterServed(): void {
  served = { accounts: [], expiresAt: 0 }
}

/**
 * Saved Claude accounts the 9router currently reports usage for. Reading them natively as well
 * would spend a second call on the same login, so callers skip these while the summary is fresh.
 */
export function claudeAccountIdsServedByNineRouter(
  accounts: readonly { id: string; label: string | undefined }[],
  now: number,
  aliases?: GlobalSettings['nineRouterAccountAliases']
): Set<string> {
  if (now >= served.expiresAt || served.accounts.length === 0) {
    return new Set()
  }
  const matches = matchNineRouterAccounts(
    accounts.map((a) => ({
      key: a.id,
      provider: 'claude' as const,
      label: a.label,
      aliasKey: nineRouterAccountAliasKey('claude', a.id)
    })),
    served.accounts,
    aliases
  )
  return new Set(matches.keys())
}

/** The name the status bar shows for a saved Claude account (its nickname, else the email's local part). */
function claudeAccountLabel(
  account: ClaudeManagedAccount,
  names: GlobalSettings['accountNames']
): string | undefined {
  const nickname = resolveAccountName(names, 'claude', {
    email: account.email,
    organization: account.organizationUuid
  })
  return (
    getAccountDisplayName({ displayName: nickname, email: account.email }) ??
    (account.organizationName?.trim() || undefined)
  )
}

/** The inactive Claude accounts still worth a native read: those the 9router is not serving now. */
export function withoutServedClaudeAccounts<T extends { id: string }>(
  inactive: readonly T[],
  settings: Pick<
    GlobalSettings,
    'claudeManagedAccounts' | 'accountNames' | 'nineRouterAccountAliases'
  >,
  now: number
): T[] {
  const served = claudeAccountIdsServedByNineRouter(
    settings.claudeManagedAccounts.map((account) => ({
      id: account.id,
      label: claudeAccountLabel(account, settings.accountNames)
    })),
    now,
    settings.nineRouterAccountAliases
  )
  return served.size === 0 ? [...inactive] : inactive.filter((account) => !served.has(account.id))
}
