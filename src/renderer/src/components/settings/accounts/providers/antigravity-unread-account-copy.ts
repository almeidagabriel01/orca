import type { Translate } from '@/i18n/use-translate'
import type { AntigravityAccountState } from '../../../../../../shared/agent-accounts/antigravity/antigravity-account-types'

/** Title and detail for a signed-in agy whose keychain can't be read: the last verified login
 *  stands in when one is known. */
export function antigravityUnreadAccountCopy(
  state: AntigravityAccountState | null,
  t: Translate
): { title: string; detail: string } {
  const fallbackEmail =
    state?.currentAccount?.lastKnownEmail ??
    state?.accounts.find((a) => a.id === state.selectedAccountId)?.email ??
    null
  if (fallbackEmail) {
    return {
      title: fallbackEmail,
      detail: t('accounts.antigravity.unreadFallbackDetail', 'Last known login · keychain changed')
    }
  }
  return {
    title: t('accounts.antigravity.signedInUnread', 'agy is signed in'),
    detail: t(
      'accounts.antigravity.unreadDetail',
      'Show the account to see which one. macOS may ask you to allow keychain access.'
    )
  }
}
