import type { ClaudeRateLimitAccountsState } from '../../../../../../shared/agent-accounts/managed-account-types'
import { getAccountDisplayName } from '../../../../../../shared/agent-accounts/managed-account-display-names'
import type { Translate } from '@/i18n/use-translate'
import {
  formatClaudeMismatchedLogin,
  getClaudeAccountOrganizationLabel
} from '@/lib/provider-accounts/claude-account-label'
import { getProviderAccountRuntime } from '../../../provider-accounts/provider-account-visibility'
import {
  formatLastSignedIn,
  getClaudeAccountRuntimeLabel,
  joinAccountDetails
} from '../scope/accounts-pane-runtime'

export function claudeAccountRowCopy({
  account,
  plan,
  scopeRuntimeLabel,
  isRemoteScope,
  t,
  intlLocale
}: {
  account: ClaudeRateLimitAccountsState['accounts'][number]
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
  const organization = getClaudeAccountOrganizationLabel(account, t)
  const runtimeLabel = getClaudeAccountRuntimeLabel(account, scopeRuntimeLabel)
  const mismatchedLogin = account.mismatchedLogin
    ? formatClaudeMismatchedLogin(account.mismatchedLogin, t)
    : null
  const status = mismatchedLogin
    ? t(
        'accounts.claude.signedInAsOther',
        'Signed in as {{value0}} instead. Sign in again to use this account',
        { value0: mismatchedLogin }
      )
    : account.needsSignIn
      ? t('accounts.claude.signInRequired', 'Sign in again to use this account')
      : plan
  const identity = joinAccountDetails([
    'Claude',
    name,
    namedEmail,
    organization,
    isRemoteScope && isWsl ? scopeRuntimeLabel : null,
    runtimeLabel
  ])
  return {
    name,
    subtitle: joinAccountDetails([namedEmail, organization, status]),
    identity,
    menuLabel: account.displayName || isWsl || organization ? identity : name,
    runtimeLabel,
    mismatchedLogin,
    lastSignedIn: formatLastSignedIn(account.lastAuthenticatedAt, t, intlLocale)
  }
}
