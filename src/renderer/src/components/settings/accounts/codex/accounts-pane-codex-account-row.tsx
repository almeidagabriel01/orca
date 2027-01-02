import type { CodexRateLimitAccountsState } from '../../../../../../shared/agent-accounts/managed-account-types'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { selectCodexProviderAccount } from '@/runtime/provider-accounts/observations/runtime-provider-account-selection'
import {
  getProviderAccountRuntime,
  providerAccountIsActiveInView
} from '../../../provider-accounts/provider-account-visibility'
import type { AccountsPaneSectionModel } from '../accounts-pane-types'
import { getAccountDisplayName } from '#shared/agent-accounts/managed-account-display-names'
import { AccountNameInlineEdit } from '../account-name-inline-edit'
import { isEditingAccountName } from '../account-name-field'
import { AccountRowMoreMenu } from '../account-row-more-menu'
import { AccountCard, AccountCardTag } from '../account-card'
import { AccountCardUsage, AccountUsageDetails } from '../account-card-usage'
import { accountResetAction } from '../account-reset-action'
import { codexAccountRowCopy } from './codex-account-row-copy'
import {
  CodexSignInAgain,
  codexAccountProblem,
  readCodexAccountSignIn,
  reauthenticateCodexAccount
} from './codex-sign-in-again'
import { getObservedCodexAccountPlan } from '@/lib/provider-accounts/observed-account-plans'

export function renderCodexAccountRow(
  account: CodexRateLimitAccountsState['accounts'][number],
  model: AccountsPaneSectionModel,
  t: Translate = translate,
  intlLocale?: string,
  orderHandle?: React.ReactNode
): React.JSX.Element {
  const {
    accountRuntime,
    accountRuntimeUnavailable,
    accountVisibilityOptions,
    codexAccountUsage,
    codexAccounts,
    codexAction,
    isRemoteAccountScope,
    renameAccount,
    runCodexAccountAction,
    setRemoveCodexTarget,
    setEditingNameKey,
    accountOwner,
    usageActions
  } = model
  const nameTarget = { provider: 'codex' as const, id: account.id }
  const nameKey = `codex:${account.id}`
  const isActive = providerAccountIsActiveInView(
    account,
    codexAccounts,
    accountRuntime,
    accountVisibilityOptions
  )
  const accountRuntimeView = getProviderAccountRuntime(account)
  const pauseControl = accountRuntimeView.runtime === 'host' ? model.pausedAccounts : undefined
  const isPaused = pauseControl?.isPaused('codex', account.id) === true
  const { needsSignIn, canSelect, reading } = readCodexAccountSignIn(account, model)
  const problem = needsSignIn ? codexAccountProblem(account, isActive, t, intlLocale) : null
  const plan = getObservedCodexAccountPlan(codexAccountUsage, account, accountRuntimeView)
  // An unnamed row falls back to the email's local part; blank clears back to it.
  const emailName = getAccountDisplayName({ email: account.email }) ?? account.email
  const isEditing = isEditingAccountName(model, nameTarget)
  const isRenaming = model.renamingAccountKeys.has(nameKey)
  const resetAction = accountResetAction({
    reset: usageActions?.codexReset,
    accountId: account.id,
    reading,
    isActive,
    isWsl: accountRuntimeView.runtime === 'wsl'
  })
  const isRemoving = codexAction === `remove:${account.id}`
  const isBusy = codexAction !== 'idle' || accountRuntimeUnavailable
  const clearRenameTarget = (): void =>
    setEditingNameKey((current) => (current === nameKey ? null : current))
  const copy = codexAccountRowCopy({
    account,
    accounts: codexAccounts.accounts,
    plan,
    scopeRuntimeLabel: accountRuntime.label,
    isRemoteScope: isRemoteAccountScope,
    t,
    intlLocale
  })
  const selectAccount = canSelect
    ? () => {
        void runCodexAccountAction(
          `select:${account.id}`,
          () =>
            selectCodexProviderAccount(accountOwner, {
              accountId: account.id,
              ...accountRuntimeView
            }),
          accountRuntimeView
        )
      }
    : undefined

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
      selecting={codexAction === `select:${account.id}`}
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
      email={copy.email}
      problem={problem}
      info={
        <>
          {copy.lastSignedIn && <div className="text-muted-foreground">{copy.lastSignedIn}</div>}
          <AccountUsageDetails limits={reading} />
        </>
      }
      usage={
        needsSignIn ? undefined : (
          <AccountCardUsage
            provider="codex"
            reading={reading}
            isRefreshing={usageActions?.refreshingCodex === true}
            onRefresh={usageActions?.refreshCodex}
            refreshDisabled={accountRuntimeUnavailable}
            reset={resetAction}
            t={t}
          />
        )
      }
      onSelect={selectAccount}
      selectDisabled={isBusy}
      action={
        problem ? (
          <CodexSignInAgain
            account={account}
            identity={copy.identity}
            problem={problem}
            model={model}
          />
        ) : undefined
      }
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
                  disabled: isBusy || !!model.codexLoginUrl,
                  pending: codexAction === `reauth:${account.id}`,
                  onSignInAgain: () => reauthenticateCodexAccount(account, model)
                }
          }
          pause={
            pauseControl
              ? {
                  paused: isPaused,
                  disabled: isRemoving,
                  onToggle: () => pauseControl.toggle('codex', account.id)
                }
              : undefined
          }
          remove={{
            label: t('accounts.rowMenu.remove', 'Remove…'),
            disabled: isBusy,
            onRemove: () => setRemoveCodexTarget({ id: account.id, runtime: accountRuntimeView })
          }}
          t={t}
        />
      }
    />
  )
}
