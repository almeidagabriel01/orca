import type { Translate } from '@/i18n/use-translate'
import { selectCodexProviderAccount } from '@/runtime/provider-accounts/observations/runtime-provider-account-selection'
import { AccountUsageDetails, AccountUsageSummary } from '../account-card-usage'
import { getObservedAccountUsage } from '../../../../../../shared/agent-usage/rate-limits/account-usage-observations'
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
} from '../../../../../../shared/agent-accounts/managed-account-display-names'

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

export function renderCodexSystemDefaultButton(
  model: AccountsPaneSectionModel,
  t: Translate
): React.JSX.Element {
  const {
    accountOwner,
    accountRuntime,
    accountRuntimeSentenceLabel,
    accountRuntimeUnavailable,
    accountVisibilityOptions,
    codexAccounts,
    codexAction,
    isRemoteAccountScope,
    runCodexAccountAction,
    systemCodexActive,
    systemCodexIdentity,
    systemCodexMissingSignIn,
    systemCodexNeedsSignIn,
    visibleCodexAccounts
  } = model
  const systemDefaultLanes = getSystemDefaultLanes(
    accountRuntime,
    systemDefaultCandidates(codexAccounts.accounts, visibleCodexAccounts, accountVisibilityOptions),
    codexAccounts,
    isRemoteAccountScope
  )
  const systemDefaultName =
    accountRuntime.runtime === 'host' ? codexAccounts.systemDefaultDisplayName : undefined
  const name = getCodexOwnLoginName(model)
  const title = name ?? t('accounts.ownLogin', "This computer's login")
  const reading =
    systemCodexNeedsSignIn || systemCodexIdentity?.authKind === 'api-key'
      ? null
      : getObservedAccountUsage(model.codexAccountUsage, {
          accountId: null,
          runtime: accountRuntime.runtime,
          wslDistro: accountRuntime.wslDistro ?? null
        })
  // `pausedAccounts` is set only while automatic switching is on; WSL accounts never switch automatically.
  const automaticSwitchingOn = accountRuntime.runtime === 'host' && !!model.pausedAccounts
  return (
    <OwnLoginCard
      model={model}
      target={{ provider: 'codex', id: SYSTEM_DEFAULT_ACCOUNT_NAME_KEY }}
      account={{ displayName: systemDefaultName, email: systemCodexIdentity?.email }}
      name={name}
      t={t}
      card={{
        label: joinAccountDetails([
          'Codex',
          title,
          systemCodexIdentity?.email,
          accountRuntime.label
        ]),
        selecting: codexAction === 'select:system',
        info: reading && <AccountUsageDetails limits={reading} />,
        usage:
          !systemCodexNeedsSignIn && systemCodexIdentity?.authKind !== 'api-key' ? (
            <AccountUsageSummary limits={reading} />
          ) : undefined
      }}
      active={systemCodexActive && model.codexAccountsLoaded !== false}
      attention={
        systemCodexNeedsSignIn &&
        t('auto.components.settings.AccountsPane.93c47b333a', 'Needs sign-in')
      }
      canRename={accountRuntime.runtime === 'host'}
      detail={
        systemCodexNeedsSignIn ? (
          systemCodexMissingSignIn ? (
            t(
              'auto.components.settings.AccountsPane.codexSystemDefaultNeedsSignIn',
              'No Codex sign-in was found for {{value0}}.',
              { value0: accountRuntimeSentenceLabel }
            )
          ) : (
            t(
              'auto.components.settings.AccountsPane.fd62f37c24',
              'The Codex login on {{value0}} is out of date.',
              { value0: accountRuntimeSentenceLabel }
            )
          )
        ) : (
          <>
            {getCodexSystemDefaultSubtitle(
              systemCodexIdentity,
              accountRuntimeSentenceLabel,
              t,
              clearsHiddenWslLanes(systemDefaultLanes)
            )}
            {automaticSwitchingOn && (
              <div>
                {t(
                  'accounts.automaticSwitch.codexSystemDefaultNote',
                  'Automatic switching only moves to accounts saved in Orca.'
                )}
              </div>
            )}
          </>
        )
      }
      onSelect={() =>
        void runSystemDefaultSelect(
          systemDefaultLanes,
          accountOwner,
          runCodexAccountAction,
          selectCodexProviderAccount
        )
      }
      disabled={
        model.codexAccountsLoaded === false || codexAction !== 'idle' || accountRuntimeUnavailable
      }
    />
  )
}
