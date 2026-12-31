import type { ClaudeRateLimitAccountsState } from '#shared/agent-accounts/managed-account-types'
import { getAccountDisplayName } from '#shared/agent-accounts/managed-account-display-names'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { selectClaudeProviderAccount } from '@/runtime/provider-accounts/observations/runtime-provider-account-selection'
import {
  getProviderAccountRuntime,
  providerAccountIsActiveInView
} from '../../../provider-accounts/provider-account-visibility'
import type { AccountsPaneSectionModel } from '../accounts-pane-types'
import { canOfferClaudeSignInLink } from './claude-sign-in-link-menu'
import {
  ClaudeSignInAgain,
  claudeAccountNeedsSignIn,
  reauthenticateClaudeAccount
} from './claude-sign-in-again'
import { claudeAccountRowCopy } from './claude-account-row-copy'
import { AccountNameInlineEdit } from '../account-name-inline-edit'
import { isEditingAccountName } from '../account-name-field'
import { AccountRowMoreMenu } from '../account-row-more-menu'
import { AccountCard, AccountCardTag } from '../account-card'
import { AccountCardUsage, AccountUsageDetails } from '../account-card-usage'
import { getObservedAccountUsage } from '#shared/agent-usage/rate-limits/account-usage-observations'
import { getObservedAccountPlan } from '@/lib/provider-accounts/observed-account-plans'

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
    renameAccount,
    renamingAccountKeys,
    runClaudeAccountAction,
    setRemoveClaudeTarget,
    setEditingNameKey,
    usageActions
  } = model
  const nameTarget = { provider: 'claude' as const, id: account.id }
  const nameKey = `claude:${account.id}`
  const isActive = providerAccountIsActiveInView(
    account,
    claudeAccounts,
    accountRuntime,
    accountVisibilityOptions
  )
  const isRemoving = claudeAction === `remove:${account.id}`
  const isBusy = claudeAction !== 'idle' || accountRuntimeUnavailable
  const isEditing = isEditingAccountName(model, nameTarget)
  const isRenaming = renamingAccountKeys.has(nameKey)
  const accountRuntimeView = getProviderAccountRuntime(account)
  const pauseControl = accountRuntimeView.runtime === 'host' ? model.pausedAccounts : undefined
  const isPaused = pauseControl?.isPaused('claude', account.id) === true
  // An unnamed row falls back to the email's local part; blank clears back to it.
  const emailName = getAccountDisplayName({ email: account.email }) ?? account.email
  const clearRenameTarget = (): void =>
    setEditingNameKey((current) => (current === nameKey ? null : current))
  const needsSignIn = claudeAccountNeedsSignIn(account, model)
  const reading = needsSignIn
    ? null
    : getObservedAccountUsage(claudeAccountUsage, { accountId: account.id, ...accountRuntimeView })
  const unreadAccountId =
    !isRemoteAccountScope && accountRuntimeView.runtime === 'host' ? account.id : undefined
  const plan = getObservedAccountPlan(claudeAccountUsage, account.id, accountRuntimeView)
  const copy = claudeAccountRowCopy({
    account: needsSignIn ? { ...account, needsSignIn } : account,
    plan,
    scopeRuntimeLabel: accountRuntime.label,
    isRemoteScope: isRemoteAccountScope,
    t,
    intlLocale
  })
  // The host refuses a login it can't sign in, so Switch is unavailable.
  const selectAccount = needsSignIn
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

  return (
    <AccountCard
      accountId={account.id}
      key={account.id}
      title={
        isEditing ? (
          <AccountNameInlineEdit
            displayName={account.displayName ?? null}
            fallbackLabel={emailName}
            t={t}
            onCancel={clearRenameTarget}
            onSave={(displayName) => {
              clearRenameTarget()
              return renameAccount(nameTarget, displayName)
            }}
          />
        ) : (
          copy.name
        )
      }
      orderHandle={orderHandle}
      label={copy.identity}
      selecting={claudeAction === `select:${account.id}`}
      tags={
        accountRuntimeView.runtime === 'wsl' ? (
          <AccountCardTag>{copy.runtimeLabel}</AccountCardTag>
        ) : undefined
      }
      active={isActive}
      paused={isPaused}
      editing={isEditing}
      renaming={isRenaming}
      facts={copy.facts}
      fullFacts={copy.fullFacts}
      email={copy.email}
      problem={copy.problem}
      info={
        <>
          {copy.lastSignedIn && <div className="text-muted-foreground">{copy.lastSignedIn}</div>}
          <AccountUsageDetails limits={reading} unreadAccountId={unreadAccountId} />
        </>
      }
      usage={
        needsSignIn ? undefined : (
          <AccountCardUsage
            provider="claude"
            reading={reading}
            isRefreshing={usageActions?.refreshingClaude === true}
            onRefresh={usageActions?.refreshClaude}
            refreshDisabled={accountRuntimeUnavailable}
            unreadAccountId={unreadAccountId}
            t={t}
          />
        )
      }
      onSelect={selectAccount}
      selectDisabled={isBusy}
      action={needsSignIn ? <ClaudeSignInAgain account={account} model={model} t={t} /> : undefined}
      menu={
        <AccountRowMoreMenu
          accountLabel={copy.menuLabel}
          rename={{
            disabled: isRemoving,
            pending: isRenaming,
            onRename: () => setEditingNameKey(nameKey)
          }}
          signInAgain={
            needsSignIn
              ? undefined
              : {
                  label: t('accounts.codex.signInAgain', 'Sign in again'),
                  disabled: isBusy,
                  pending: claudeAction === `reauth:${account.id}`,
                  onSignInAgain: () => reauthenticateClaudeAccount(account, model, false)
                }
          }
          copySignInLink={
            canOfferClaudeSignInLink(accountRuntimeView.runtime)
              ? {
                  disabled: isRemoteAccountScope || isBusy,
                  onCopyLink: () => reauthenticateClaudeAccount(account, model, true)
                }
              : undefined
          }
          pause={
            pauseControl
              ? {
                  paused: isPaused,
                  disabled: isRemoving,
                  onToggle: () => pauseControl.toggle('claude', account.id)
                }
              : undefined
          }
          remove={{
            label: t('accounts.rowMenu.remove', 'Remove…'),
            disabled: isBusy,
            onRemove: () => setRemoveClaudeTarget({ id: account.id, runtime: accountRuntimeView })
          }}
          t={t}
        />
      }
    />
  )
}
