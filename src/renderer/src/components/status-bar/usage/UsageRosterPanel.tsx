import React from 'react'
import { ChevronRight, RotateCcw } from 'lucide-react'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { DropdownMenuLateItemsFocus } from '@/components/ui/dropdown-menu-late-items-focus'
import { useResetCountdownClock } from '@/components/status-bar/usage/useResetCountdownClock'
import { useTranslate } from '@/i18n/use-translate'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { UsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import { UsageProviderRefreshContext } from './ProviderDetailsMenu'
import { needsUsageRefresh } from './usage-row-actions'
import {
  getUsageWindowSections,
  hasUsageData
} from '../../../../../shared/agent-usage/display/usage-provider-windows'
import { getUsageRosterRowState, needsKeychainPermission } from './usage-roster-row-state'
import { usageAfterReset } from '../../../../../shared/agent-usage/display/usage-after-reset'
import type { StatusBarUsageMode } from '../../../../../shared/status-bar/status-bar-usage-mode'
import type { StatusBarUsageAccounts } from '#shared/status-bar/status-bar-usage-accounts'
import type { StatusBarUsageWindows } from '#shared/status-bar/status-bar-usage-windows'
import { UsageRowPreferencePickers } from './UsageRowPreferencePickers'
import { sortUsageRosterRows, type UsageRowChip } from '../composition/status-bar-usage-chips'
import {
  getUsageChipOrderKey,
  moveUsageKeyByOffset,
  orderUsageRowChips,
  reorderUsageKeys
} from '../composition/status-bar-usage-order'
import { SortableUsageRosterList } from './UsageOrderSortable'
import { providerRosterSortRank } from './usage-headline-sections'
import { UsageHeaderRefreshButton, UsageOptionsMenu } from './UsageOptionsMenu'
import type { UsageMachineView } from './use-usage-host-options'
import { UsageMachineSwitcher } from './UsageMachineSwitcher'
import type { UsageAgentSession } from './usage-account-sessions'
import { UsageRow } from './UsageRosterRow'
import { UsageRosterRest } from './UsageRosterSkeleton'
import { useUsageRosterSwitch, type UsageRosterLoading } from './use-usage-roster-switch'

type ProviderId = ProviderRateLimits['provider']
const NOT_LOADING: UsageRosterLoading = { isLoading: false, waiting: [] }

/** Render one usage row per provider; hosts can wrap rows with account controls or detail menus. */
export function UsageRosterPanel({
  providers,
  accountRows,
  display,
  statusBarUsageMode,
  usageAccounts,
  onUsageAccountsChange,
  usageWindows,
  onUsageWindowsChange,
  usageOrder,
  onUsageOrderChange,
  isRefreshing,
  onRefresh,
  isProviderRefreshing,
  onRefreshProvider,
  onOpenProvider,
  onSignIn,
  canSignIn,
  onManageAccounts,
  onUsageDetails,
  actionsAvailable = true,
  machine,
  loading = NOT_LOADING,
  renderRow,
  sessionsForRow
}: {
  providers: ProviderRateLimits[]
  /** With 'All accounts': one row per account, grouped by provider; replaces the provider rows. */
  accountRows?: readonly UsageRowChip[]
  display: UsagePercentageDisplay
  machine?: UsageMachineView
  loading?: UsageRosterLoading
  statusBarUsageMode: StatusBarUsageMode
  /** Present where saved accounts could add chips to the row. */
  usageAccounts?: StatusBarUsageAccounts
  onUsageAccountsChange?: (accounts: StatusBarUsageAccounts) => void
  usageWindows?: StatusBarUsageWindows
  onUsageWindowsChange?: (windows: StatusBarUsageWindows) => void
  usageOrder?: readonly string[]
  onUsageOrderChange?: (order: string[]) => void
  isRefreshing: boolean
  onRefresh: () => void
  isProviderRefreshing?: (provider: ProviderId) => boolean
  onRefreshProvider?: (provider: ProviderId) => void
  onOpenProvider: (provider: ProviderId) => void
  onSignIn: (provider: ProviderId) => void
  canSignIn: (provider: ProviderId) => boolean
  onManageAccounts: () => void
  actionsAvailable?: boolean
  onUsageDetails: () => void
  // Return null to use the default row instead of a host-supplied detail/account wrapper.
  renderRow?: (
    p: ProviderRateLimits,
    row: React.ReactNode,
    entry: UsageRowChip,
    renderRowWithAction: (action: React.ReactNode) => React.ReactNode
  ) => React.ReactNode
  sessionsForRow?: (entry: UsageRowChip) => readonly UsageAgentSession[]
}): React.JSX.Element {
  const t = useTranslate()
  const panelId = React.useId()
  // Why: one boundary-scheduled clock keeps every open row current without per-provider timers.
  const rows: readonly UsageRowChip[] = accountRows ?? providers.map((p) => ({ id: p.provider, p }))
  const now = useResetCountdownClock(
    rows.flatMap(({ p: provider }) => {
      const resets = getUsageWindowSections(provider).flatMap((section) =>
        section.window ? [section.window.resetsAt] : []
      )
      const retryAtMs = provider.status === 'error' ? provider.usageMetadata?.retryAtMs : undefined
      return typeof retryAtMs === 'number' && Number.isFinite(retryAtMs)
        ? [...resets, retryAtMs]
        : resets
    }),
    true,
    true // Submenus also show ages, such as "Last read 5m ago".
  )
  const drawnRows = rows.map((row) => ({ ...row, p: usageAfterReset(row.p, now) }))
  const hasCustomOrder = Boolean(usageOrder && usageOrder.length > 0)
  const sorted = hasCustomOrder
    ? orderUsageRowChips(drawnRows, usageOrder!)
    : sortUsageRosterRows(drawnRows, providerRosterSortRank)
  const visibleOrderKeys = sorted.map(getUsageChipOrderKey)
  const canReorder = Boolean(onUsageOrderChange) && sorted.length > 1

  const handleReorder = (fromKey: string, toKey: string): void => {
    const next = reorderUsageKeys(visibleOrderKeys, fromKey, toKey, usageOrder ?? [])
    if (next) {
      onUsageOrderChange?.(next)
    }
  }

  const handleMoveByOffset = (key: string, delta: -1 | 1): void => {
    const next = moveUsageKeyByOffset(visibleOrderKeys, key, delta, usageOrder ?? [])
    if (next) {
      onUsageOrderChange?.(next)
    }
  }

  const refreshContext = React.useMemo(
    () =>
      actionsAvailable && onRefreshProvider
        ? {
            onRefreshProvider,
            isProviderRefreshing: isProviderRefreshing ?? (() => false)
          }
        : null,
    [actionsAvailable, onRefreshProvider, isProviderRefreshing]
  )

  const renderRosterEntry = (
    entry: UsageRowChip,
    index: number,
    reorderGrip?: React.ReactNode
  ): React.JSX.Element => {
    const p = entry.p
    const key = entry.id
    // Why: actions follow the raw reading; a passed reset changes only the numbers drawn.
    const raw = rows.find((row) => row.id === key) ?? entry
    // Why: with accounts, a rule between providers keeps each provider's rows together.
    const groupRule =
      accountRows && index > 0 && sorted[index - 1]!.p.provider !== p.provider ? (
        <div className="border-t border-border/50" />
      ) : null
    const hasAnyWindow = hasUsageData(p)
    const state = getUsageRosterRowState(p, hasAnyWindow, t, statusBarUsageMode)
    const showSignInAction = actionsAvailable && state.kind === 'sign-in' && canSignIn(p.provider)
    const noteId = state.note ? `${panelId}-note-${key}` : undefined
    const providerRefreshing = isProviderRefreshing?.(p.provider) ?? false
    const showRowRefresh =
      actionsAvailable &&
      !showSignInAction &&
      Boolean(onRefreshProvider) &&
      needsUsageRefresh(raw.p, now)
    const buildRow = (action?: React.ReactNode): React.ReactNode => (
      <UsageRow
        noteId={noteId}
        p={p}
        display={display}
        state={state}
        showSignInAction={showSignInAction}
        now={now}
        mode={statusBarUsageMode}
        accountLabel={entry.accountLabel}
        selected={entry.selected}
        sessions={sessionsForRow?.(entry)}
        onRetry={actionsAvailable ? onRefresh : undefined}
        reorderGrip={reorderGrip}
        onRefresh={showRowRefresh ? () => onRefreshProvider?.(p.provider) : undefined}
        isRefreshing={providerRefreshing}
        action={action}
      />
    )
    const rowNode = buildRow()
    if (showSignInAction) {
      return (
        <div key={key} data-usage-roster-row={key}>
          {groupRule}
          <DropdownMenuItem
            onSelect={() => onSignIn(p.provider)}
            className="w-full cursor-pointer rounded-none px-3.5 py-2.5"
          >
            {rowNode}
          </DropdownMenuItem>
        </div>
      )
    }
    if (actionsAvailable && onRefreshProvider && !hasAnyWindow && needsKeychainPermission(raw.p)) {
      return (
        <div key={key} data-usage-roster-row={key}>
          {groupRule}
          <DropdownMenuItem
            aria-describedby={noteId}
            onSelect={(event) => {
              event.preventDefault()
              onRefreshProvider(p.provider)
            }}
            className="w-full cursor-pointer rounded-none px-3.5 py-2.5"
          >
            {rowNode}
          </DropdownMenuItem>
        </div>
      )
    }
    const custom = actionsAvailable ? renderRow?.(raw.p, rowNode, raw, buildRow) : null
    return (
      <div key={key} data-usage-roster-row={key}>
        {groupRule}
        {custom ? (
          <UsageProviderRefreshContext.Provider value={refreshContext}>
            {custom}
          </UsageProviderRefreshContext.Provider>
        ) : (
          <DropdownMenuItem
            aria-describedby={noteId}
            disabled={!actionsAvailable}
            onSelect={() => onOpenProvider(p.provider)}
            className="w-full cursor-pointer rounded-none px-3.5 py-2.5"
          >
            {rowNode}
          </DropdownMenuItem>
        )}
      </div>
    )
  }

  const { bodyRef, beforeChange, waitingRows } = useUsageRosterSwitch({
    loading,
    rowCount: sorted.length,
    mode: statusBarUsageMode,
    machineKey: `${machine?.pickedHostId}|${machine?.shownHostId}`
  })

  const showMachineSwitcher =
    machine !== undefined && (machine.hasOtherMachines || machine.pickedHostId !== null)

  return (
    <div className="@container w-full text-xs">
      <div className="flex items-center justify-between gap-2 px-3.5 pb-2 pt-3">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 text-muted-foreground">
          <span className="shrink-0 text-[13px] font-semibold text-foreground">
            {t('auto.components.status.bar.UsageRosterPanel.title', 'Usage')}
          </span>
          {showMachineSwitcher && machine ? (
            <UsageMachineSwitcher machine={machine} onBeforeChange={beforeChange} />
          ) : (
            <span className="truncate text-[11px]">
              · {t('auto.components.status.bar.UsageRosterPanel.allAgents', 'all agents')}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {hasCustomOrder && onUsageOrderChange ? (
            <button
              type="button"
              data-usage-reset-order=""
              onClick={() => onUsageOrderChange([])}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
            >
              <RotateCcw size={10} aria-hidden="true" />
              {t('components.status-bar.usage.order.resetDefault', 'Reset default order')}
            </button>
          ) : null}
          <UsageHeaderRefreshButton
            disabled={!actionsAvailable}
            isRefreshing={isRefreshing}
            onRefresh={onRefresh}
          />
          <UsageOptionsMenu />
        </div>
      </div>
      <UsageRowPreferencePickers
        {...(usageAccounts && onUsageAccountsChange
          ? { usageAccounts, onUsageAccountsChange }
          : {})}
        {...(usageWindows && onUsageWindowsChange ? { usageWindows, onUsageWindowsChange } : {})}
      />
      <div className="border-t border-border/70" />
      {/* Outside the busy body, which may hold back what it contains. */}
      <span role="status" className="sr-only">
        {loading.isLoading
          ? t('auto.components.status.bar.UsageRosterPanel.loadingUsage', 'Loading usage…')
          : null}
      </span>
      <div
        ref={bodyRef}
        data-usage-roster-body=""
        aria-busy={loading.isLoading}
        className="overflow-hidden [interpolate-size:allow-keywords]"
      >
        {canReorder ? (
          <SortableUsageRosterList
            keys={visibleOrderKeys}
            onReorder={handleReorder}
            onMoveByOffset={handleMoveByOffset}
            renderItem={(_key, index, control) =>
              renderRosterEntry(sorted[index]!, index, control?.grip)
            }
          />
        ) : (
          sorted.map((entry, index) => renderRosterEntry(entry, index))
        )}
        <UsageRosterRest
          isLoading={loading.isLoading}
          isEmpty={sorted.length === 0}
          rows={waitingRows}
          mode={statusBarUsageMode}
        />
      </div>
      <div className="border-t border-border/70" />
      <DropdownMenuItem
        disabled={!actionsAvailable}
        onSelect={onUsageDetails}
        className="w-full cursor-pointer justify-between rounded-none px-3.5 py-2.5 text-[13px] text-foreground"
      >
        {t('auto.components.status.bar.UsageRosterPanel.usageDetails', 'Usage details & history')}
        <ChevronRight size={14} className="text-muted-foreground" />
      </DropdownMenuItem>
      <DropdownMenuItem
        disabled={!actionsAvailable}
        onSelect={onManageAccounts}
        className="w-full cursor-pointer justify-between rounded-none px-3.5 py-2.5 text-[13px] text-foreground"
      >
        {t('auto.components.status.bar.StatusBar.75ded02687', 'Manage Accounts…')}
        <ChevronRight size={14} className="text-muted-foreground" />
      </DropdownMenuItem>
      <DropdownMenuLateItemsFocus />
    </div>
  )
}
