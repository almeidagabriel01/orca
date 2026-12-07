import React from 'react'
import { ChevronRight, RefreshCw, RotateCcw } from 'lucide-react'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/class-names'
import { useResetCountdownClock } from '@/components/status-bar/usage/useResetCountdownClock'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { UsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import {
  getProviderDisplayName,
  getUsageWindowSections,
  hasUsageData
} from '../../../../../shared/agent-usage/display/usage-provider-windows'
import { formatPlanLabel } from './usage-roster-formatting'
import { getUsageRosterRowState, type UsageRosterRowState } from './usage-roster-row-state'
import type { StatusBarUsageMode } from '../../../../../shared/status-bar/status-bar-usage-mode'
import type { StatusBarUsageAccounts } from '../../../../../shared/status-bar/status-bar-usage-accounts'
import type { StatusBarUsageWindows } from '../../../../../shared/status-bar/status-bar-usage-windows'
import { UsageRowPreferencePickers } from './UsageRowPreferencePickers'
import { sortUsageRosterRows, type UsageRowChip } from '../composition/status-bar-usage-chips'
import {
  getUsageChipOrderKey,
  moveUsageKeyByOffset,
  orderUsageRowChips,
  reorderUsageKeys
} from '../composition/status-bar-usage-order'
import { SortableUsageRosterList } from './UsageOrderSortable'
import { SelectedAccountBadge } from './account-usage-chip'
import { providerPrimaryMaxUsed, windowWordLabel, usedSections } from './usage-headline-sections'
import { soonestResetLabel } from './usage-reset-caption'
import { UsageDisplayToggle } from './usage-meter'
import { UsageWindowMetric } from './usage-window-metric'
import { UsageActivityRing, UsageRowSessionCounts } from './usage-agent-sessions-view'
import type { UsageAgentSession } from './usage-account-sessions'
import { PrepaidBalanceRosterSummary } from './PrepaidBalanceDetails'
import { UsageRosterRowSummary } from './UsageRosterRowSummary'
import { UsageNoteInfo } from './UsageNoteInfo'

type ProviderId = ProviderRateLimits['provider']
const NO_SESSIONS: readonly UsageAgentSession[] = []

export function UsageRow({
  p,
  display,
  state,
  showSignInAction,
  now,
  mode = 'verbose',
  noteId,
  accountLabel,
  selected = false,
  sessions = NO_SESSIONS,
  reorderGrip
}: {
  p: ProviderRateLimits
  display: UsagePercentageDisplay
  noteId?: string
  state: UsageRosterRowState
  showSignInAction: boolean
  now: number
  mode?: StatusBarUsageMode
  /** With 'All accounts': the row is this account's, and each window shows its own reset. */
  accountLabel?: string
  selected?: boolean
  /** The agents billing this row's account, already scoped to it. */
  sessions?: readonly UsageAgentSession[]
  reorderGrip?: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const sections = usedSections(p, t)
  const hasUsage = sections.length > 0 || Boolean(p.prepaidBalance)
  const name = getProviderDisplayName(p.provider)
  const plan = formatPlanLabel(p.planType, p.provider)
  const isDetailed = mode === 'verbose'
  // Why: Detailed lists every window below, so a top-right summary would repeat one of them.
  const showDetails = hasUsage && isDetailed
  const isAccountRow = accountLabel !== undefined
  const soonestReset =
    showDetails && !isAccountRow ? soonestResetLabel(sections, now, intlLocale, t) : null

  return (
    <div
      data-usage-mode={mode}
      className={cn('flex min-w-0 flex-1 flex-col', isDetailed ? 'gap-0.5' : 'gap-1')}
    >
      <div className={cn('flex items-center', isDetailed ? 'gap-1.5' : 'gap-2.5')}>
        {reorderGrip}
        <span
          className={cn(
            'flex shrink-0 items-center justify-center rounded-md border border-border bg-secondary',
            isDetailed ? 'size-[18px]' : 'size-5'
          )}
        >
          <UsageActivityRing provider={p.provider} sessions={sessions} />
        </span>
        <span
          className={cn(
            'shrink truncate font-medium text-foreground',
            isDetailed ? 'text-[12px] leading-tight' : 'text-[13px]',
            // Why: a fixed minimum would leave a gap before the reset that follows a short name.
            showDetails ? 'min-w-0' : 'min-w-14'
          )}
        >
          {name}
          {isAccountRow ? <span> · {accountLabel}</span> : null}
          {plan ? <span className="font-normal text-muted-foreground"> · {plan}</span> : null}
        </span>
        {isAccountRow && selected ? <SelectedAccountBadge /> : null}
        {!hasUsage ? (
          <>
            {/* Why wrap: the chip shows only an alert, so this row is where the message is read. */}
            <span className="min-w-0 text-[11px] break-words text-muted-foreground">
              {state.statusLabel}
            </span>
            {state.note ? (
              <>
                <UsageNoteInfo note={state.note} />
                <span id={noteId} hidden>
                  {state.note}
                </span>
              </>
            ) : null}
            {showSignInAction ? (
              <span className="ml-auto shrink-0 rounded-md border border-border bg-secondary px-2.5 py-0.5 text-xs text-foreground">
                {t('auto.components.status.bar.StatusBar.c35af53b73', 'Sign in')}
              </span>
            ) : null}
          </>
        ) : showDetails ? (
          <>
            {soonestReset ? (
              <span
                data-usage-reset
                className="shrink-0 text-[10px] leading-tight text-muted-foreground"
              >
                {soonestReset}
              </span>
            ) : null}
            <UsageRowSessionCounts sessions={sessions} inline />
          </>
        ) : (
          <UsageRosterRowSummary p={p} display={display} now={now} />
        )}
      </div>
      {state.detail ? (
        <span
          className={cn(
            'text-[11px] break-words text-muted-foreground',
            isDetailed ? 'pl-[22px] text-[10px] leading-tight' : 'pl-[30px]'
          )}
        >
          {state.detail}
        </span>
      ) : null}
      {showDetails && sections.length > 0 ? (
        <div className="flex flex-col gap-1 pl-[22px]">
          {sections.map((section) => {
            return (
              <UsageWindowMetric
                key={section.label}
                p={p}
                section={section}
                label={windowWordLabel(p, section, t)}
                display={display}
                now={now}
                showReset={isAccountRow}
              />
            )
          })}
        </div>
      ) : showDetails && p.prepaidBalance ? (
        <PrepaidBalanceRosterSummary balance={p.prepaidBalance} />
      ) : null}
      {!showDetails ? <UsageRowSessionCounts sessions={sessions} /> : null}
    </div>
  )
}

/** Render one usage row per provider; hosts can wrap rows with account controls or detail menus. */
export function UsageRosterPanel({
  providers,
  accountRows,
  display,
  statusBarUsageMode,
  onStatusBarUsageModeChange,
  usageAccounts,
  onUsageAccountsChange,
  usageWindows,
  onUsageWindowsChange,
  usageOrder,
  onUsageOrderChange,
  isRefreshing,
  onRefresh,
  onOpenProvider,
  onSignIn,
  canSignIn,
  onManageAccounts,
  onUsageDetails,
  actionsAvailable = true,
  renderRow,
  sessionsForRow
}: {
  providers: ProviderRateLimits[]
  /** With 'All accounts': one row per account, grouped by provider; replaces the provider rows. */
  accountRows?: readonly UsageRowChip[]
  display: UsagePercentageDisplay
  statusBarUsageMode: StatusBarUsageMode
  onStatusBarUsageModeChange: (mode: StatusBarUsageMode) => void
  /** Present where saved accounts could add chips to the row. */
  usageAccounts?: StatusBarUsageAccounts
  onUsageAccountsChange?: (accounts: StatusBarUsageAccounts) => void
  usageWindows?: StatusBarUsageWindows
  onUsageWindowsChange?: (windows: StatusBarUsageWindows) => void
  usageOrder?: readonly string[]
  onUsageOrderChange?: (order: string[]) => void
  isRefreshing: boolean
  onRefresh: () => void
  onOpenProvider: (provider: ProviderId) => void
  onSignIn: (provider: ProviderId) => void
  canSignIn: (provider: ProviderId) => boolean
  onManageAccounts: () => void
  actionsAvailable?: boolean
  onUsageDetails: () => void
  // Return null to use the default row instead of a host-supplied detail/account wrapper.
  renderRow?: (p: ProviderRateLimits, row: React.ReactNode, entry: UsageRowChip) => React.ReactNode
  sessionsForRow?: (entry: UsageRowChip) => readonly UsageAgentSession[]
}): React.JSX.Element {
  const t = useTranslate()
  const panelId = React.useId()
  // Why: one boundary-scheduled clock keeps every open row current without per-provider timers.
  const rows: readonly UsageRowChip[] = accountRows ?? providers.map((p) => ({ id: p.provider, p }))
  const now = useResetCountdownClock(
    rows.flatMap((row) =>
      getUsageWindowSections(row.p).flatMap((section) =>
        section.window ? [section.window.resetsAt] : []
      )
    )
  )
  const isDetailed = statusBarUsageMode === 'verbose'
  const hasCustomOrder = Boolean(usageOrder && usageOrder.length > 0)
  const sorted = hasCustomOrder
    ? orderUsageRowChips(rows, usageOrder!)
    : sortUsageRosterRows(rows, (p) => providerPrimaryMaxUsed(p, t))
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

  const renderRosterEntry = (
    entry: UsageRowChip,
    index: number,
    reorderGrip?: React.ReactNode
  ): React.JSX.Element => {
    const p = entry.p
    const key = entry.id
    // Why: with accounts, a rule between providers keeps each provider's rows together.
    const groupRule =
      accountRows && index > 0 && sorted[index - 1]!.p.provider !== p.provider ? (
        <div className="border-t border-border/50" />
      ) : null
    const hasAnyWindow = hasUsageData(p)
    const state = getUsageRosterRowState(p, hasAnyWindow, t)
    const showSignInAction = actionsAvailable && state.kind === 'sign-in' && canSignIn(p.provider)
    const noteId = state.note ? `${panelId}-note-${key}` : undefined
    const rowNode = (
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
        reorderGrip={reorderGrip}
      />
    )
    const itemPadding = isDetailed ? 'px-2.5 py-1.5' : 'px-3.5 py-2.5'
    if (showSignInAction) {
      return (
        <React.Fragment key={key}>
          {groupRule}
          <DropdownMenuItem
            onSelect={() => onSignIn(p.provider)}
            className={cn('w-full cursor-pointer rounded-none', itemPadding)}
          >
            {rowNode}
          </DropdownMenuItem>
        </React.Fragment>
      )
    }
    const custom = actionsAvailable ? renderRow?.(p, rowNode, entry) : null
    return (
      <React.Fragment key={key}>
        {groupRule}
        {custom ?? (
          <DropdownMenuItem
            aria-describedby={noteId}
            disabled={!actionsAvailable}
            onSelect={() => onOpenProvider(p.provider)}
            className={cn('w-full cursor-pointer rounded-none', itemPadding)}
          >
            {rowNode}
          </DropdownMenuItem>
        )}
      </React.Fragment>
    )
  }

  return (
    <div className="@container w-full text-xs">
      <div
        className={cn(
          'flex items-center justify-between gap-2',
          isDetailed ? 'px-3 pb-1.5 pt-2' : 'px-3.5 pb-2 pt-3'
        )}
      >
        <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
          <span className="text-[13px] font-semibold text-foreground">
            {t('auto.components.status.bar.UsageRosterPanel.title', 'Usage')}
          </span>
          <span className="truncate text-[11px]">
            · {t('auto.components.status.bar.UsageRosterPanel.allAgents', 'all agents')}
          </span>
          <DropdownMenuItem
            onSelect={(event) => {
              event.preventDefault()
              onRefresh()
            }}
            disabled={!actionsAvailable}
            aria-label={t('auto.components.status.bar.StatusBar.3325d996cb', 'Refresh rate limits')}
            className="size-5 justify-center p-0"
          >
            <RefreshCw size={12} className={isRefreshing ? 'animate-spin' : ''} />
          </DropdownMenuItem>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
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
          <UsageDisplayToggle asMenuItem />
        </div>
      </div>
      <UsageRowPreferencePickers
        dense={isDetailed}
        statusBarUsageMode={statusBarUsageMode}
        onStatusBarUsageModeChange={onStatusBarUsageModeChange}
        {...(usageAccounts && onUsageAccountsChange
          ? { usageAccounts, onUsageAccountsChange }
          : {})}
        {...(usageWindows && onUsageWindowsChange ? { usageWindows, onUsageWindowsChange } : {})}
      />
      <div className="border-t border-border/70" />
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
      <div className="border-t border-border/70" />
      <DropdownMenuItem
        disabled={!actionsAvailable}
        onSelect={onUsageDetails}
        className={cn(
          'w-full cursor-pointer justify-between rounded-none text-foreground',
          isDetailed ? 'px-3 py-1.5 text-[12px]' : 'px-3.5 py-2.5 text-[13px]'
        )}
      >
        {t('auto.components.status.bar.UsageRosterPanel.usageDetails', 'Usage details & history')}
        <ChevronRight size={14} className="text-muted-foreground" />
      </DropdownMenuItem>
      <DropdownMenuItem
        disabled={!actionsAvailable}
        onSelect={onManageAccounts}
        className={cn(
          'w-full cursor-pointer justify-between rounded-none text-foreground',
          isDetailed ? 'px-3 py-1.5 text-[12px]' : 'px-3.5 py-2.5 text-[13px]'
        )}
      >
        {t('auto.components.status.bar.StatusBar.75ded02687', 'Manage Accounts…')}
        <ChevronRight size={14} className="text-muted-foreground" />
      </DropdownMenuItem>
    </div>
  )
}
