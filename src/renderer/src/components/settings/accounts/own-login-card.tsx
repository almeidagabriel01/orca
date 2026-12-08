import type { Translate } from '@/i18n/use-translate'
import type { AccountsPaneSectionModel, RenameAccountTarget } from './accounts-pane-types'
import {
  AccountRenameButton,
  isEditingAccountName,
  renderAccountNameInput
} from './account-name-field'
import { renamingAccountKey } from './account-rename-runner'
import { AccountCard, AccountCardTag } from './account-card'

/** The host login's card: its name (never "System default") or the editor, a default tag, and the pencil. */
export function OwnLoginCard({
  model,
  target,
  account,
  name,
  active,
  disabled,
  canRename,
  onSelect,
  attention,
  detail,
  t
}: {
  model: AccountsPaneSectionModel
  target: RenameAccountTarget
  account: { displayName?: string | null; email?: string | null }
  name: string | undefined
  active: boolean
  disabled: boolean
  canRename: boolean
  onSelect: () => void
  attention?: boolean | string
  detail: React.ReactNode
  t: Translate
}): React.JSX.Element {
  const editing = isEditingAccountName(model, target)
  return (
    <AccountCard
      title={
        editing
          ? renderAccountNameInput(model, target, account, t)
          : (name ?? t('accounts.ownLogin', "This computer's login"))
      }
      tags={<AccountCardTag tone="runtime">{t('accounts.defaultBadge', 'default')}</AccountCardTag>}
      active={active}
      attention={attention}
      detail={detail}
      onSelect={editing ? undefined : onSelect}
      selectDisabled={disabled}
      editing={editing}
      actions={
        canRename ? (
          <AccountRenameButton
            t={t}
            pending={model.renamingAccountKeys.has(renamingAccountKey(target))}
            onRename={() => model.setEditingNameKey(renamingAccountKey(target))}
          />
        ) : undefined
      }
    />
  )
}
