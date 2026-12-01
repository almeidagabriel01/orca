import type { ManagedDataAccountsState } from '../../shared/agent-accounts/managed-account-types'

/** A saved account's label is its only name, so it cannot be cleared; the own login's
 *  (`id` null) can, back to the default. */
export function renamedAccountsState(
  state: ManagedDataAccountsState,
  id: string | null,
  label: string
): ManagedDataAccountsState {
  if (id === null) {
    const { systemDefaultLabel: _previous, ...rest } = state
    const name = label.trim()
    return name ? { ...rest, systemDefaultLabel: name } : rest
  }
  // The state schema refuses a blank or over-long label before anything is written.
  const accounts = state.accounts.map((a) => (a.id === id ? { ...a, label: label.trim() } : a))
  return { ...state, accounts }
}
