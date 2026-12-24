import type { Translate } from '@/i18n/use-translate'
import type { AccountsPaneSectionModel, RenameAccountTarget } from './accounts-pane-types'
import {
  AccountRenameButton,
  isEditingAccountName,
  renderAccountNameInput
} from './account-name-field'
import { renamingAccountKey } from './account-rename-runner'
import { AccountCard, AccountCardTag } from './account-card'
import { AccountRowMoreMenu } from './account-row-more-menu'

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
  card,
  t
}: {
  model: AccountsPaneSectionModel
  target: RenameAccountTarget
  account: { displayName?: string | null; email?: string | null }
  name: string | undefined
  active: boolean
  disabled: boolean
  canRename: boolean
  /** Absent when selecting cannot help, such as a login that needs a sign-in. */
  onSelect?: () => void
  attention?: boolean | string
  detail: React.ReactNode
  /** Upstream card extras: accessible label, switching spinner, usage and its details. */
  card?: Pick<React.ComponentProps<typeof AccountCard>, 'label' | 'selecting' | 'info' | 'usage'>
  t: Translate
}): React.JSX.Element {
  const editing = isEditingAccountName(model, target)
  const reapply = active && !disabled && !editing ? onSelect : undefined
  return (
    <AccountCard
      {...card}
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
        canRename || reapply ? (
          <>
            {canRename ? (
              <AccountRenameButton
                t={t}
                pending={model.renamingAccountKeys.has(renamingAccountKey(target))}
                onRename={() => model.setEditingNameKey(renamingAccountKey(target))}
              />
            ) : null}
            {/* `actions` replaces the card's own menu, so the active card keeps "Switch again" here. */}
            {reapply ? (
              <AccountRowMoreMenu
                accountLabel={card?.label ?? name ?? ''}
                reapply={{ disabled: !!card?.selecting, onSelect: reapply }}
                t={t}
              />
            ) : null}
          </>
        ) : undefined
      }
    />
  )
}
