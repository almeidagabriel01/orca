import { resolveAccountName, type AccountNames } from '../account-names'
import { getAccountDisplayName } from '../managed-account-display-names'
import type { AntigravityAccountState } from './antigravity-account-types'

/** The name a user gave this agy login, if any; Antigravity logins are named by email. */
export function antigravityAccountName(
  names: AccountNames | null | undefined,
  email: string | null | undefined
): string | undefined {
  return resolveAccountName(names, 'antigravity', { email })
}

/** The login chats run on, as people read it: the selected saved account (launches put it back),
 *  else agy's current login. Null while Orca can't tell which (an unread or signed-out agy). */
export function antigravityChatAccountLabel(
  state: AntigravityAccountState | null | undefined,
  names: AccountNames | null | undefined
): string | null {
  if (!state) {
    return null
  }
  const chosenId = state.selectedAccountId ?? state.activeAccountId
  const email =
    state.accounts.find((account) => account.id === chosenId)?.email ??
    (state.currentAccount?.unread ? null : state.currentAccount?.email)
  return getAccountDisplayName({ displayName: antigravityAccountName(names, email), email }) ?? null
}
