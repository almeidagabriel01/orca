import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { UsageRosterPanel } from './UsageRosterPanel'
import { renderUsageRowMenu } from './render-usage-row-menu'
import { UsageRowSessionsScope } from './usage-agent-sessions-view'
import type { UsageAgentSession } from './usage-account-sessions'
import type { UsageRowChip } from '../composition/status-bar-usage-chips'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { useStatusBarController } from '../composition/use-status-bar-controller'

type StatusBarController = NonNullable<ReturnType<typeof useStatusBarController>>

/** The usage menu's roster and per-provider drill-ins; split out because the menu starts closed. */
export function StatusBarUsageMenuPanel({
  controller,
  sessionOwner,
  chipSessions
}: {
  controller: StatusBarController
  sessionOwner: RuntimeClientTarget | null
  chipSessions: (chip: UsageRowChip) => UsageAgentSession[]
}): React.JSX.Element {
  const t = useTranslate()
  const {
    anyFetching,
    canSignInFromUsageRow,
    handleManageAccounts,
    handleOpenProviderAccounts,
    handleRefresh,
    handleRefreshProvider,
    handleUsageDetails,
    isProviderRefreshing,
    isRefreshing,
    ownerUsage,
    remoteOwner,
    rosterProviders,
    usageChips,
    hasSavedAccounts,
    statusBarUsageAccounts,
    setStatusBarUsageAccounts,
    statusBarUsageWindows,
    setStatusBarUsageWindows,
    statusBarUsageOrder,
    setStatusBarUsageOrder,
    statusBarUsageMode,
    usageMachine,
    usagePercentageDisplay
  } = controller
  return (
    <UsageRosterPanel
      // Why: a WSL distro's accounts are managed on this device, so its rows stay actionable.
      actionsAvailable={
        remoteOwner === null ||
        remoteOwner.environmentId !== null ||
        remoteOwner.wslDistro !== undefined
      }
      providers={rosterProviders}
      {...(usageChips.some((chip) => chip.accountLabel !== undefined)
        ? { accountRows: usageChips }
        : {})}
      display={usagePercentageDisplay}
      machine={usageMachine}
      statusBarUsageMode={statusBarUsageMode}
      {...(hasSavedAccounts
        ? {
            usageAccounts: statusBarUsageAccounts,
            onUsageAccountsChange: setStatusBarUsageAccounts
          }
        : {})}
      usageWindows={statusBarUsageWindows}
      onUsageWindowsChange={setStatusBarUsageWindows}
      usageOrder={statusBarUsageOrder}
      onUsageOrderChange={setStatusBarUsageOrder}
      isRefreshing={isRefreshing || anyFetching}
      onRefresh={handleRefresh}
      isProviderRefreshing={isProviderRefreshing}
      onRefreshProvider={(provider) => void handleRefreshProvider(provider)}
      onOpenProvider={handleOpenProviderAccounts}
      onSignIn={handleOpenProviderAccounts}
      canSignIn={canSignInFromUsageRow}
      onManageAccounts={handleManageAccounts}
      onUsageDetails={handleUsageDetails}
      sessionsForRow={chipSessions}
      renderRow={(p, rowNode, entry, renderRowWithAction) => {
        const menu = renderUsageRowMenu(
          { ownerUsage, sessionOwner, hostLabel: remoteOwner?.label, t },
          p,
          rowNode,
          entry,
          renderRowWithAction
        )
        return menu === null ? null : (
          <UsageRowSessionsScope sessions={chipSessions(entry)} owner={sessionOwner}>
            {menu}
          </UsageRowSessionsScope>
        )
      }}
    />
  )
}
