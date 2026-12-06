import { RefreshCw, Trash2 } from 'lucide-react'
import type { ClaudeRateLimitAccountsState } from '../../../../../../shared/agent-accounts/managed-account-types'
import { getAccountDisplayName } from '../../../../../../shared/agent-accounts/managed-account-display-names'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { selectClaudeProviderAccount } from '@/runtime/provider-accounts/observations/runtime-provider-account-selection'
import { signInClaudeAccountOnHost } from '@/runtime/provider-accounts/sign-in/runtime-host-account-sign-in-client'
import { ButtonGroup } from '../../../ui/button-group'
import {
  getProviderAccountRuntime,
  providerAccountIsActiveInView
} from '../../../provider-accounts/provider-account-visibility'
import {
  formatAccountTimestamp,
  getClaudeAccountRuntimeLabel,
  joinAccountDetails
} from '../scope/accounts-pane-runtime'
import type { AccountsPaneSectionModel } from '../accounts-pane-types'
import {
  canOfferClaudeSignInLink,
  ClaudeSignInLinkMenu,
  withCopiedClaudeLink
} from './claude-sign-in-link-menu'
import {
  AccountRenameButton,
  isEditingAccountName,
  renderAccountNameInput
} from '../account-name-field'
import { AccountPauseButton } from '../account-pause-button'
import { AccountCard, AccountCardTag } from '../account-card'
import { AccountRowActionButton } from '../provider-account-list'
import { getObservedAccountPlan } from '@/lib/provider-accounts/observed-account-plans'
import { getClaudeAccountOrganizationLabel } from '@/lib/provider-accounts/claude-account-label'

export function renderClaudeAccountRow(
  account: ClaudeRateLimitAccountsState['accounts'][number],
  model: AccountsPaneSectionModel,
  t: Translate = translate,
  intlLocale?: string,
  orderHandle?: React.ReactNode
): React.JSX.Element {
  const {
    accountOwner,
    accountRuntime,
    accountRuntimeUnavailable,
    accountVisibilityOptions,
    claudeAccountUsage,
    claudeAccounts,
    claudeAction,
    isRemoteAccountScope,
    renamingAccountKeys,
    runClaudeAccountAction,
    setRemoveClaudeTarget,
    setEditingNameKey
  } = model
  const nameTarget = { provider: 'claude' as const, id: account.id }
  const isActive = providerAccountIsActiveInView(
    account,
    claudeAccounts,
    accountRuntime,
    accountVisibilityOptions
  )
  const editing = isEditingAccountName(model, nameTarget)
  const isReauthing = claudeAction === `reauth:${account.id}`
  const isBusy = claudeAction !== 'idle' || accountRuntimeUnavailable
  const accountRuntimeView = getProviderAccountRuntime(account)
  const pauseControl = accountRuntimeView.runtime === 'host' ? model.pausedAccounts : undefined
  const isPaused = pauseControl?.isPaused('claude', account.id) === true
  const accountLabel = getAccountDisplayName(account) ?? account.email
  const plan = getObservedAccountPlan(claudeAccountUsage, account.id, accountRuntimeView)
  // The name leads; the sign-in email stays visible, most of all when it needs signing in.
  const namedEmail = account.email
  const organization = getClaudeAccountOrganizationLabel(account, t)
  const reauthenticate = (copyLink: boolean): Promise<void> =>
    runClaudeAccountAction(
      `reauth:${account.id}`,
      () =>
        // A server's login runs there; its prompt in this section relays the link and code.
        accountOwner.kind === 'environment'
          ? signInClaudeAccountOnHost(accountOwner, account.id)
          : withCopiedClaudeLink(
              copyLink,
              window.api.claudeAccounts.reauthenticate({
                accountId: account.id,
                copyLink
              })
            ),
      accountRuntimeView
    )

  const subtitle = joinAccountDetails(
    account.needsSignIn
      ? [
          namedEmail,
          organization,
          t('accounts.claude.signInRequired', 'Sign in again to use this account')
        ]
      : [organization, plan, namedEmail]
  )
  const lastSignedInTitle = account.lastAuthenticatedAt
    ? t('accounts.lastSignedInTooltip', 'Last signed in: {{value0}}', {
        value0: formatAccountTimestamp(account.lastAuthenticatedAt, intlLocale)
      })
    : undefined

  return (
    <AccountCard
      key={account.id}
      title={editing ? renderAccountNameInput(model, nameTarget, account, t) : accountLabel}
      orderHandle={orderHandle}
      tags={
        <AccountCardTag tone="runtime">
          {getClaudeAccountRuntimeLabel(account, accountRuntime.label)}
        </AccountCardTag>
      }
      active={isActive}
      paused={isPaused}
      detail={
        subtitle ? (
          <span className="truncate" title={subtitle}>
            {subtitle}
          </span>
        ) : undefined
      }
      tooltip={lastSignedInTitle}
      onSelect={
        editing
          ? undefined
          : () => {
              void runClaudeAccountAction(
                `select:${account.id}`,
                () =>
                  selectClaudeProviderAccount(accountOwner, {
                    accountId: account.id,
                    ...accountRuntimeView
                  }),
                accountRuntimeView
              )
            }
      }
      selectDisabled={isBusy || account.needsSignIn}
      actions={
        <>
          {pauseControl ? (
            <AccountPauseButton
              paused={isPaused}
              disabled={claudeAction === `remove:${account.id}`}
              onToggle={() => pauseControl.toggle('claude', account.id)}
              t={t}
            />
          ) : null}
          <AccountRenameButton
            t={t}
            disabled={claudeAction === `remove:${account.id}`}
            pending={renamingAccountKeys.has(`claude:${account.id}`)}
            onRename={() => setEditingNameKey(`claude:${account.id}`)}
          />
          {canOfferClaudeSignInLink(accountRuntimeView.runtime) ? (
            <ButtonGroup>
              <AccountRowActionButton
                icon={<RefreshCw className="size-3.5" />}
                label={t('accounts.claude.signInAgain', 'Sign in again')}
                onClick={(event) => {
                  event.stopPropagation()
                  void reauthenticate(false)
                }}
                disabled={isBusy}
                pending={isReauthing}
              />
              <ClaudeSignInLinkMenu
                variant="ghost-muted"
                disabled={isRemoteAccountScope || isBusy}
                onCopyLink={() => void reauthenticate(true)}
                className="h-[26px] w-4"
              />
            </ButtonGroup>
          ) : (
            <AccountRowActionButton
              icon={<RefreshCw className="size-3.5" />}
              label={t('accounts.claude.signInAgain', 'Sign in again')}
              onClick={(event) => {
                event.stopPropagation()
                void reauthenticate(false)
              }}
              disabled={isBusy}
              pending={isReauthing}
            />
          )}
          <AccountRowActionButton
            icon={<Trash2 className="size-3.5" />}
            label={t('auto.components.settings.AccountsPane.db209ee572', 'Remove')}
            onClick={(event) => {
              event.stopPropagation()
              setRemoveClaudeTarget({
                id: account.id,
                runtime: getProviderAccountRuntime(account)
              })
            }}
            disabled={isBusy}
            destructive
          />
        </>
      }
    />
  )
}
