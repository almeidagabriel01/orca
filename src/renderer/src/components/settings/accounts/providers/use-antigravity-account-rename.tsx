import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { AccountNames } from '../../../../../../shared/agent-accounts/account-names'
import { antigravityAccountName } from '../../../../../../shared/agent-accounts/antigravity/antigravity-account-label'
import { AccountNameInput, AccountRenameButton } from '../account-name-field'

/** Names logins by email, as everywhere else; an unread login is read before it can be named. */
export type AntigravityAccountRenameControls = {
  names: AccountNames | null | undefined
  /** The email whose new name is being saved. */
  pendingEmail: string | null
  onRename: (email: string, name: string) => void
}

// Edits agy's current login once a read says which one it is.
const CURRENT_LOGIN = '\u0000current'

/** The agy login cards' name editing; `currentEmail` is the current login's, null while unread. */
export function useAntigravityAccountRename(
  rename: AntigravityAccountRenameControls | undefined,
  currentEmail: string | null
) {
  const t = useTranslate()
  const [editing, setEditing] = useState<string | null>(null)
  const editingEmail = (editing === CURRENT_LOGIN ? currentEmail : editing)?.toLowerCase()
  const nameOf = (email: string | null | undefined) =>
    rename ? antigravityAccountName(rename.names, email) : undefined
  const isEditing = (email: string | null | undefined) =>
    Boolean(rename && email && email.toLowerCase() === editingEmail)
  /** The login's name (or email, or `fallback`), or its name editor while it is edited. */
  const titleFor = (email: string | null | undefined, fallback: string): React.ReactNode =>
    rename && email && isEditing(email) ? (
      <AccountNameInput
        t={t}
        saved={nameOf(email)}
        placeholder={email.split('@')[0]}
        onDone={(name) => {
          setEditing(null)
          if (name !== null) {
            rename.onRename(email, name)
          }
        }}
      />
    ) : (
      (nameOf(email) ?? email ?? fallback)
    )
  // A named login keeps its email in sight.
  const namedEmail = (email: string | null | undefined) =>
    email && nameOf(email) ? <span className="truncate">{email}</span> : null
  const renameButton = (email: string | null | undefined, onRename?: () => void) =>
    rename && (email || onRename) ? (
      <AccountRenameButton
        t={t}
        pending={Boolean(email && rename.pendingEmail === email)}
        onRename={onRename ?? (() => setEditing(email ?? null))}
      />
    ) : null
  const editCurrent = () => setEditing(CURRENT_LOGIN)
  return { nameOf, isEditing, titleFor, namedEmail, renameButton, editCurrent }
}
