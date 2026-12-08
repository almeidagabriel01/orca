import type { AntigravityAccountState } from '../../shared/agent-accounts/antigravity/antigravity-account-types'
import type { AntigravityLoginView } from './native-account-login-view'
import type { AntigravityAccountVault } from './native-account-store'

/** `unread`: agy is signed in, but which account isn't known without reading its login. */
export function antigravityAccountState(
  vault: AntigravityAccountVault,
  login: AntigravityLoginView | 'unread' | null,
  restoresSelectionAtLaunch: boolean,
  now: number
): AntigravityAccountState {
  const known = login === 'unread' ? null : login
  const activeAccountId =
    known?.accountId && vault.accounts.some((entry) => entry.id === known.accountId)
      ? known.accountId
      : null
  const lastKnownEmail =
    login === 'unread'
      ? (vault.verifiedLogin?.email ??
        vault.accounts.find((entry) => entry.id === vault.selectedAccountId)?.email ??
        null)
      : null
  return {
    accounts: vault.accounts.map((account) => {
      const {
        credentials: _credentials,
        usage: _usage,
        signedOutAt: _signedOutAt,
        ...summary
      } = account
      return summary
    }),
    activeAccountId,
    selectedAccountId: vault.selectedAccountId,
    ...(restoresSelectionAtLaunch ? { restoresSelectionAtLaunch: true as const } : {}),
    currentAccount:
      login === 'unread'
        ? {
            email: null,
            subject: null,
            authMethod: '',
            identityKnown: false,
            unread: true,
            ...(lastKnownEmail ? { lastKnownEmail } : {})
          }
        : known
          ? {
              email: known.email,
              subject: known.subject,
              authMethod: known.authMethod,
              identityKnown: known.subject !== null,
              ...(known.expiresAt === undefined
                ? {}
                : known.expiresAt <= now
                  ? { expiredAt: known.expiresAt }
                  : { expiresIn: known.expiresAt - now }),
              ...(known.expiresAt !== undefined && known.cannotRefresh
                ? { cannotRefresh: true as const }
                : {})
            }
          : null
  }
}
