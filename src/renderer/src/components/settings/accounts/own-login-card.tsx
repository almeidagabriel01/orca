import type { Translate } from '@/i18n/use-translate'
import type { AccountsPaneSectionModel, RenameAccountTarget } from './accounts-pane-types'
import {
  AccountRenameButton,
  isEditingAccountName,
  renderAccountNameInput
} from './account-name-field'
import { renamingAccountKey } from './account-rename-runner'
import { AccountCard } from './account-card'

/** The CLI login's card plus the rename pencil and inline name editor. */
export function OwnLoginCard({
  model,
  target,
  account,
  canRename,
  card,
  t
}: {
  model: AccountsPaneSectionModel
  target: RenameAccountTarget
  account: { displayName?: string | null; email?: string | null }
  canRename: boolean
  card: React.ComponentProps<typeof AccountCard>
  t: Translate
}): React.JSX.Element {
  const editing = isEditingAccountName(model, target)
  const pending = model.renamingAccountKeys.has(renamingAccountKey(target))
  return (
    <AccountCard
      {...card}
      title={editing ? renderAccountNameInput(model, target, account, t) : card.title}
      editing={editing}
      renaming={pending}
      onSelect={editing ? undefined : card.onSelect}
      menu={
        canRename ? (
          <AccountRenameButton
            t={t}
            pending={pending}
            onRename={() => model.setEditingNameKey(renamingAccountKey(target))}
          />
        ) : undefined
      }
    />
  )
}
