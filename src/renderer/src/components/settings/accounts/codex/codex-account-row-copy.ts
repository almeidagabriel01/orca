import type { CodexRateLimitAccountsState } from '#shared/agent-accounts/managed-account-types'
import { getCodexAccountDisplayDetail } from '#shared/agent-accounts/codex-account-display-label'
import { getAccountDisplayName } from '#shared/agent-accounts/managed-account-display-names'
import type { Translate } from '@/i18n/use-translate'
import { getProviderAccountRuntime } from '../../../provider-accounts/provider-account-visibility'
import {
  accountFacts,
  formatLastSignedIn,
  getCodexAccountRuntimeLabel,
  joinAccountDetails
} from '../scope/accounts-pane-runtime'

export function codexAccountRowCopy({
  account,
  accounts,
  plan,
  scopeRuntimeLabel,
  isRemoteScope,
  t,
  intlLocale
}: {
  account: CodexRateLimitAccountsState['accounts'][number]
  accounts: CodexRateLimitAccountsState['accounts']
  plan: string | null
  scopeRuntimeLabel: string
  isRemoteScope: boolean
  t: Translate
  intlLocale?: string
}) {
  const isWsl = getProviderAccountRuntime(account).runtime === 'wsl'
  const name = getAccountDisplayName(account) ?? account.email
  // The sign-in email stays visible: an unnamed row shows only its local part.
  const namedEmail = account.email
  const detail = getCodexAccountDisplayDetail(account, accounts)
  const runtimeLabel = getCodexAccountRuntimeLabel(account, scopeRuntimeLabel)
  const identity = joinAccountDetails([
    'Codex',
    name,
    namedEmail,
    detail,
    isRemoteScope && isWsl ? scopeRuntimeLabel : null,
    runtimeLabel
  ])
  return {
    name,
    facts: accountFacts([detail, plan]),
    email: namedEmail,
    identity,
    menuLabel: account.displayName || isWsl || detail ? identity : name,
    runtimeLabel,
    lastSignedIn: formatLastSignedIn(account.lastAuthenticatedAt, t, intlLocale)
  }
}
