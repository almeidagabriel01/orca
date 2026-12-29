import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { UsageRosterPanel } from './UsageRosterPanel'
import { renderUsageRowMenu } from './render-usage-row-menu'
import { UsageRowSessionsScope } from './usage-agent-sessions-view'
import type { UsageAgentSession } from './usage-account-sessions'
import type { NineRouterStatusAccount } from '#shared/nine-router/nine-router-contract'
import type { UsageRowChip } from '../composition/status-bar-usage-chips'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import type { UsageRosterLoading } from './use-usage-roster-switch'
import type { useStatusBarController } from '../composition/use-status-bar-controller'

type StatusBarController = NonNullable<ReturnType<typeof useStatusBarController>>

/** The usage menu's roster and per-provider drill-ins; split out because the menu starts closed. */
export function StatusBarUsageMenuPanel({
  controller,
  sessionOwner,
  chipSessions,
  chipRouted,
  loading
}: {
  controller: StatusBarController
  sessionOwner: RuntimeClientTarget | null
  chipSessions: (chip: UsageRowChip) => UsageAgentSession[]
  chipRouted: (chip: UsageRowChip) => NineRouterStatusAccount[]
  loading: UsageRosterLoading
}): React.JSX.Element {
  const t = useTranslate()
  const {
    answeredUsageProviders,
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
      providers={answeredUsageProviders}
      {...(usageChips.some((chip) => chip.accountLabel !== undefined)
        ? { accountRows: usageChips }
        : {})}
      loading={loading}
      display={usagePercentageDisplay}
      machine={usageMachine}
      statusBarUsageMode={statusBarUsageMode}
      // Why while loading: the picker must not leave and return as the machine answers.
      {...(hasSavedAccounts || (loading.isLoading && statusBarUsageAccounts === 'all')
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
          <UsageRowSessionsScope
            sessions={chipSessions(entry)}
            owner={sessionOwner}
            routed={chipRouted(entry)}
          >
            {menu}
          </UsageRowSessionsScope>
        )
      }}
    />
  )
}
