import type { Translate } from '@/i18n/use-translate'
import { selectCodexProviderAccount } from '@/runtime/provider-accounts/observations/runtime-provider-account-selection'
import { AddCliLoginButton, cliLoginIsSaved, NoCliLoginButton } from '../add-cli-login'
import { readingNeedsSignIn } from '#shared/agent-usage/rate-limits/usage-sign-out'
import { SignInStepsButton } from '../account-problem'
import { cliLoginLabel } from '#shared/agent-accounts/cli-login-label'
import { cliLoginHint } from '../cli-login-hint'
import { codexSystemDefaultProblem } from './codex-sign-in-again'
import { AccountUsageDetails, AccountUsageSummary } from '../account-card-usage'
import { getObservedAccountUsage } from '#shared/agent-usage/rate-limits/account-usage-observations'
import { getCodexSystemDefaultSubtitle, joinAccountDetails } from '../scope/accounts-pane-runtime'
import {
  clearsHiddenWslLanes,
  getSystemDefaultLanes,
  runSystemDefaultSelect,
  systemDefaultCandidates
} from '../scope/system-default-lanes'
import type { AccountsPaneSectionModel } from '../accounts-pane-types'
import { OwnLoginCard } from '../own-login-card'
import {
  getAccountDisplayName,
  SYSTEM_DEFAULT_ACCOUNT_NAME_KEY
} from '#shared/agent-accounts/managed-account-display-names'

/** The host's own Codex login's name: its nickname, else its email's local part. */
export function getCodexOwnLoginName(model: AccountsPaneSectionModel): string | undefined {
  // The name belongs to the host's own login, so a WSL distro's login has none.
  return model.accountRuntime.runtime === 'host'
    ? getAccountDisplayName({
        displayName: model.codexAccounts.systemDefaultDisplayName,
        email: model.systemCodexIdentity?.email
      })
    : undefined
}

/** The user's name for the host's own login; a WSL distro's login has none. */
function systemDefaultName(model: AccountsPaneSectionModel): string | undefined {
  return model.accountRuntime.runtime === 'host'
    ? model.codexAccounts.systemDefaultDisplayName
    : undefined
}

function systemDefaultIdentity(model: AccountsPaneSectionModel, t: Translate): string {
  return joinAccountDetails([
    cliLoginLabel('codex', t),
    systemDefaultName(model),
    model.systemCodexIdentity?.email,
    model.accountRuntime.label
  ])
}

/** "Sign in again" for the machine's own login, or "Sign in" without one, on its row and on the
 *  closed provider's. */
export function codexSystemDefaultSignIn(
  model: AccountsPaneSectionModel,
  t: Translate
): React.JSX.Element | null {
  const problem = codexSystemDefaultProblem(model, t)
  if (!problem) {
    return null
  }
  const identity = systemDefaultIdentity(model, t)
  return model.systemCodexMissingSignIn ? (
    <NoCliLoginButton provider="codex" identity={identity} hint={problem.lines[0]} />
  ) : (
    <SignInStepsButton identity={identity} problem={problem} />
  )
}

function codexSystemDefaultLanes(model: AccountsPaneSectionModel) {
  return getSystemDefaultLanes(
    model.accountRuntime,
    systemDefaultCandidates(
      model.codexAccounts.accounts,
      model.visibleCodexAccounts,
      model.accountVisibilityOptions
    ),
    model.codexAccounts,
    model.isRemoteAccountScope
  )
}

/** Without a login there is nothing to switch back to, except a server's WSL lanes. */
export function codexSystemDefaultIsShown(model: AccountsPaneSectionModel): boolean {
  return (
    model.systemCodexIdentity?.authKind !== 'none' ||
    model.systemCodexActive ||
    clearsHiddenWslLanes(codexSystemDefaultLanes(model))
  )
}

function codexSystemDefaultReading(model: AccountsPaneSectionModel) {
  const { accountRuntime, systemCodexIdentity, systemCodexNeedsSignIn } = model
  return systemCodexNeedsSignIn || systemCodexIdentity?.authKind === 'api-key'
    ? null
    : getObservedAccountUsage(model.codexAccountUsage, {
        accountId: null,
        runtime: accountRuntime.runtime,
        wslDistro: accountRuntime.wslDistro ?? null
      })
}

function codexSystemDefaultSignedOut(model: AccountsPaneSectionModel): boolean {
  const reading = codexSystemDefaultReading(model)
  return (
    model.systemCodexNeedsSignIn ||
    model.systemCodexIdentity?.authKind === 'none' ||
    Boolean(reading && readingNeedsSignIn(reading))
  )
}

export function codexSystemDefaultHint(model: AccountsPaneSectionModel, t: Translate): string {
  return cliLoginHint('codex', model, codexSystemDefaultSignedOut(model), t)
}

export function renderCodexSystemDefaultButton(
  model: AccountsPaneSectionModel,
  t: Translate
): React.JSX.Element {
  const {
    accountOwner,
    accountRuntimeSentenceLabel,
    accountRuntimeUnavailable,
    codexAction,
    runCodexAccountAction,
    systemCodexActive,
    systemCodexIdentity,
    systemCodexMissingSignIn,
    systemCodexNeedsSignIn
  } = model
  const systemDefaultLanes = codexSystemDefaultLanes(model)
  const name = cliLoginLabel('codex', t)
  const email = systemCodexIdentity?.authKind === 'oauth' ? systemCodexIdentity.email : null
  const includesWsl = clearsHiddenWslLanes(systemDefaultLanes)
  const reading = codexSystemDefaultReading(model)
  const canAdd =
    Boolean(email) && !codexSystemDefaultSignedOut(model) && !cliLoginIsSaved('codex', model)
  const hint = codexSystemDefaultHint(model, t)
  const ownName = getCodexOwnLoginName(model)
  const identity = systemDefaultIdentity(model, t)
  return (
    <OwnLoginCard
      model={model}
      target={{ provider: 'codex', id: SYSTEM_DEFAULT_ACCOUNT_NAME_KEY }}
      account={{ displayName: systemDefaultName(model), email: systemCodexIdentity?.email }}
      canRename={model.accountRuntime.runtime === 'host'}
      t={t}
      card={{
        title: ownName ?? email ?? name,
        offer: canAdd && <AddCliLoginButton provider="codex" identity={identity} />,
        label: identity,
        selecting: codexAction === 'select:system',
        info:
          systemCodexNeedsSignIn || systemCodexIdentity?.authKind === 'api-key' ? null : (
            <AccountUsageDetails limits={reading} />
          ),
        usage:
          systemCodexIdentity?.authKind === 'api-key' ? undefined : (
            <AccountUsageSummary limits={reading} provider="codex" />
          ),
        active:
          systemCodexActive && model.codexAccountsLoaded !== false && !systemCodexMissingSignIn,
        problem: codexSystemDefaultProblem(model, t),
        action: codexSystemDefaultSignIn(model, t),
        shortAction: systemCodexMissingSignIn,
        notes: [hint],
        fullFacts: [hint],
        facts: (ownName || email) && !includesWsl ? [name] : undefined,
        email: ownName ? email : undefined,
        detail:
          email && includesWsl
            ? t('accounts.selection.systemDefaultIncludingWsl', '{{value0}} · including WSL', {
                value0: name
              })
            : !email && (includesWsl || systemCodexIdentity?.authKind === 'api-key')
              ? getCodexSystemDefaultSubtitle(
                  systemCodexIdentity,
                  accountRuntimeSentenceLabel,
                  t,
                  includesWsl
                )
              : undefined,
        // Already the one in use; choosing it again cannot sign it in.
        onSelect:
          systemCodexActive && systemCodexMissingSignIn
            ? undefined
            : () =>
                void runSystemDefaultSelect(
                  systemDefaultLanes,
                  accountOwner,
                  runCodexAccountAction,
                  selectCodexProviderAccount
                ),
        selectDisabled:
          model.codexAccountsLoaded === false || codexAction !== 'idle' || accountRuntimeUnavailable
      }}
    />
  )
}
