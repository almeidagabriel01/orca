import type { CodexRateLimitAccountsState } from '../../../../../../shared/agent-accounts/managed-account-types'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { selectCodexProviderAccount } from '@/runtime/provider-accounts/observations/runtime-provider-account-selection'
import { signInCodexAccountOnHost } from '@/runtime/provider-accounts/sign-in/runtime-host-account-sign-in-client'
import { getCodexAccountAuthWarning } from '../../../../../../shared/agent-accounts/codex/codex-account-auth-warning'
import {
  getProviderAccountRuntime,
  providerAccountIsActiveInView
} from '../../../provider-accounts/provider-account-visibility'
import type { AccountsPaneSectionModel } from '../accounts-pane-types'
import { getAccountDisplayName } from '../../../../../../shared/agent-accounts/managed-account-display-names'
import { AccountNameInlineEdit } from '../account-name-inline-edit'
import { isEditingAccountName } from '../account-name-field'
import { AccountCard, AccountCardTag } from '../account-card'
import { AccountCardUsage, AccountUsageDetails } from '../account-card-usage'
import { getObservedAccountUsage } from '../../../../../../shared/agent-usage/rate-limits/account-usage-observations'
import { accountResetAction } from '../account-reset-action'
import { codexAccountRowCopy } from './codex-account-row-copy'
import { codexAccountSignInState } from './codex-account-sign-in-state'
import { CodexAccountRowActions } from './codex-account-row-actions'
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
    activeCodexAccountId,
    codexAccountUsage,
    codexAccounts,
    codexAction,
    codexRateLimits,
    codexRateLimitTarget,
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
  // Desktop rate-limit polls cannot describe remote-owned account auth.
  const accountAuthWarning = isRemoteAccountScope
    ? null
    : getCodexAccountAuthWarning({
        limits: codexRateLimits,
        target: codexRateLimitTarget,
        runtime: accountRuntime,
        activeAccountId: activeCodexAccountId,
        accountId: account.id
      })
  const needsReauthentication = Boolean(accountAuthWarning)
  const accountRuntimeView = getProviderAccountRuntime(account)
  const pauseControl = accountRuntimeView.runtime === 'host' ? model.pausedAccounts : undefined
  const isPaused = pauseControl?.isPaused('codex', account.id) === true
  const { signedOut, needsSignIn, canSelect, reading } = codexAccountSignInState({
    needsReauthentication,
    usage: getObservedAccountUsage(codexAccountUsage, {
      accountId: account.id,
      ...accountRuntimeView
    }),
    lastAuthenticatedAt: account.lastAuthenticatedAt
  })
  const signedOutLabel = signedOut ? t('accounts.codex.usageSignInLabel', 'Signed out') : undefined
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
  const isReauthing = codexAction === `reauth:${account.id}`
  const isRemoving = codexAction === `remove:${account.id}`
  const isBusy = codexAction !== 'idle' || accountRuntimeUnavailable
  const clearRenameTarget = (): void =>
    setEditingNameKey((current) => (current === nameKey ? null : current))
  const copy = codexAccountRowCopy({
    account,
    accounts: codexAccounts.accounts,
    plan,
    needsReauthentication,
    scopeRuntimeLabel: accountRuntime.label,
    isRemoteScope: isRemoteAccountScope,
    t,
    intlLocale
  })
  const reauthenticate = (): Promise<void> =>
    runCodexAccountAction(
      `reauth:${account.id}`,
      () =>
        accountOwner.kind === 'environment'
          ? signInCodexAccountOnHost(accountOwner, account.id)
          : window.api.codexAccounts.reauthenticate({
              accountId: account.id
            }),
      accountRuntimeView
    )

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
              void renameAccount(nameTarget, displayName)
            }}
          />
        ) : (
          copy.name
        )
      }
      orderHandle={orderHandle}
      stackActions={needsSignIn}
      label={copy.identity}
      selecting={codexAction === `select:${account.id}`}
      tags={
        <>
          {accountRuntimeView.runtime === 'wsl' ? (
            <AccountCardTag tone="runtime">{copy.runtimeLabel}</AccountCardTag>
          ) : null}
          {signedOutLabel ? (
            <AccountCardTag tone="attention">{signedOutLabel}</AccountCardTag>
          ) : null}
        </>
      }
      stateLabel={signedOutLabel}
      active={isActive}
      paused={isPaused}
      editing={isEditing}
      renaming={isRenaming}
      attention={
        needsReauthentication &&
        t('auto.components.settings.AccountsPane.589eba1eee', 'Needs re-auth')
      }
      detail={copy.subtitle}
      info={
        <>
          {copy.lastSignedIn && <div className="text-muted-foreground">{copy.lastSignedIn}</div>}
          {needsSignIn ? (
            <div>{t('auto.components.settings.AccountsPane.93c47b333a', 'Needs sign-in')}</div>
          ) : (
            <AccountUsageDetails limits={reading} />
          )}
        </>
      }
      usage={
        needsSignIn ? undefined : (
          <AccountCardUsage
            provider="codex"
            reading={reading}
            isRefreshing={usageActions?.refreshingCodex === true}
            paused={isPaused}
            onRefresh={usageActions?.refreshCodex}
            refreshDisabled={accountRuntimeUnavailable}
            reset={resetAction}
            t={t}
          />
        )
      }
      onSelect={selectAccount}
      selectDisabled={isBusy}
      actions={
        <CodexAccountRowActions
          identity={copy.identity}
          signIn={{
            required: needsSignIn,
            disabled: isBusy,
            pending: isReauthing,
            onSignIn: () => void reauthenticate()
          }}
          menu={{
            accountLabel: copy.menuLabel,
            reapply:
              isActive && selectAccount
                ? { disabled: isBusy || isEditing, onSelect: selectAccount }
                : undefined,
            rename: {
              disabled: isRemoving,
              pending: isRenaming,
              onRename: () => setEditingNameKey(nameKey)
            },
            pause: pauseControl
              ? {
                  paused: isPaused,
                  disabled: isRemoving,
                  onToggle: () => pauseControl.toggle('codex', account.id)
                }
              : undefined,
            remove: {
              label: t('accounts.rowMenu.remove', 'Remove…'),
              disabled: isBusy,
              onRemove: () => setRemoveCodexTarget({ id: account.id, runtime: accountRuntimeView })
            }
          }}
          t={t}
        />
      }
    />
  )
}
