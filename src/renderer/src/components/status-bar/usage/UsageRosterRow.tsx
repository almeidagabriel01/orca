import React from 'react'
import { cn } from '@/lib/class-names'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { ProviderRateLimits } from '#shared/agent-usage/rate-limits/rate-limit-types'
import type { UsagePercentageDisplay } from '#shared/agent-usage/display/usage-percentage-display'
import { isSpendWithoutLimit } from '#shared/agent-usage/display/usage-provider-windows'
import { formatCompactExtraUsage } from './format-compact-extra-usage'
import { UsageRefreshButton } from './UsageRefreshButton'
import { getUsageRowProviderName } from './usage-chip-title'
import { formatPlanLabel } from '@/lib/provider-accounts/usage-roster-formatting'
import { StaleUsageNote } from './StaleUsageNote'
import type { UsageRosterRowState } from './usage-roster-row-state'
import type { StatusBarUsageMode } from '#shared/status-bar/status-bar-usage-mode'
import { SelectedAccountBadge } from './account-usage-chip'
import { windowWordLabel, usedSections } from './usage-headline-sections'
import { soonestResetLabel } from './usage-reset-caption'
import { getBlockedUsageWindows } from '#shared/agent-usage/rate-limits/rate-limit-spent-windows'
import { UsageWindowMetric } from './usage-window-metric'
import { UsageActivityRing, UsageRowSessionCounts } from './usage-agent-sessions-view'
import type { UsageAgentSession } from './usage-account-sessions'
import { PrepaidBalanceRosterSummary } from './PrepaidBalanceDetails'
import { UsageRosterRowSummary } from './UsageRosterRowSummary'
import { UsageNoteInfo } from './UsageNoteInfo'
import { formatUsageRowReading } from './usage-percentage-label'
import { UsageReadingTooltip } from './UsageReadingTooltip'

const NO_SESSIONS: readonly UsageAgentSession[] = []

/** One usage popover row: a provider, or one account of it with 'All accounts'. */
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
  reorderGrip,
  onRefresh,
  isRefreshing = false,
  action,
  onRetry
}: {
  p: ProviderRateLimits
  display: UsagePercentageDisplay
  noteId?: string
  state: UsageRosterRowState
  /** Re-reads usage; offered when the shown values come from a failed read. */
  onRetry?: () => void
  showSignInAction: boolean
  now: number
  mode?: StatusBarUsageMode
  /** With 'All accounts': the row is this account's, and each window shows its own reset. */
  accountLabel?: string
  selected?: boolean
  /** The agents billing this row's account, already scoped to it. */
  sessions?: readonly UsageAgentSession[]
  reorderGrip?: React.ReactNode
  onRefresh?: () => void
  isRefreshing?: boolean
  action?: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const sections = usedSections(p, t)
  const showSpend = isSpendWithoutLimit(p.extraUsage)
  const hasUsage = sections.length > 0 || Boolean(p.prepaidBalance) || showSpend
  const name = getUsageRowProviderName(p)
  const plan = formatPlanLabel(p.planType, p.provider)
  const isCompact = mode === 'compact'
  // Why: Detailed lists every window below, so a top-right summary would repeat one of them.
  const showDetails = hasUsage && !isCompact
  const isAccountRow = accountLabel !== undefined
  const blocked = showDetails ? getBlockedUsageWindows(p) : null
  const soonestReset =
    showDetails && !isAccountRow ? soonestResetLabel(sections, now, intlLocale, t, blocked) : null
  const pulseClass = isRefreshing ? 'animate-pulse motion-reduce:animate-none' : undefined
  const statusContent = !hasUsage ? (
    <>
      {state.statusLabel ? (
        <span
          title={isCompact ? state.statusLabel : undefined}
          className={cn(
            'min-w-0 text-[11px] text-muted-foreground',
            isCompact ? 'truncate text-right' : 'break-words',
            pulseClass
          )}
        >
          {state.statusLabel}
        </span>
      ) : null}
      {state.note ? (
        <>
          <UsageNoteInfo note={state.note} />
          <span id={noteId} hidden>
            {state.note}
          </span>
        </>
      ) : null}
      {p.provider === 'antigravity' && !p.usageMetadata?.chatBilledMethod ? (
        <span
          data-usage-placeholder=""
          className={cn(
            'w-9 shrink-0 text-right text-[12px] font-medium tabular-nums text-muted-foreground',
            !isCompact && 'ml-auto',
            pulseClass
          )}
        >
          --
        </span>
      ) : null}
      {showSignInAction ? (
        <span
          className={cn(
            'shrink-0 rounded-md border border-border bg-secondary px-2.5 py-0.5 text-xs text-foreground',
            !isCompact && p.provider !== 'antigravity' && 'ml-auto'
          )}
        >
          {t('auto.components.status.bar.StatusBar.c35af53b73', 'Sign in')}
        </span>
      ) : null}
    </>
  ) : null

  return (
    <div data-usage-mode={mode} className="flex min-w-0 flex-1 flex-col gap-1">
      <div className="flex items-center gap-2.5">
        {reorderGrip}
        <span className="flex size-5 shrink-0 items-center justify-center rounded-md border border-border bg-secondary">
          <UsageActivityRing provider={p.provider} sessions={sessions} />
        </span>
        <span
          className={cn(
            'flex shrink items-center gap-0.5 text-[13px] font-medium text-foreground',
            // Why: a fixed minimum would leave a gap before the reset that follows a short name.
            showDetails ? 'min-w-0' : 'min-w-14'
          )}
        >
          <span className="truncate">
            {name}
            {isAccountRow ? <span> · {accountLabel}</span> : null}
            {plan ? <span className="font-normal text-muted-foreground"> · {plan}</span> : null}
          </span>
          {onRefresh ? (
            <UsageRefreshButton
              providerName={name}
              isRefreshing={isRefreshing}
              onRefresh={onRefresh}
              stopRowEvents
            />
          ) : null}
        </span>
        {isAccountRow && selected ? <SelectedAccountBadge /> : null}
        {!hasUsage ? (
          isCompact ? (
            <span className="ml-auto flex min-w-0 items-center justify-end gap-2">
              {statusContent}
            </span>
          ) : (
            statusContent
          )
        ) : showDetails ? (
          <>
            {soonestReset ? (
              <span
                data-usage-reset
                className={cn('shrink-0 text-[11px] text-muted-foreground', pulseClass)}
              >
                {soonestReset}
              </span>
            ) : null}
            {showSpend ? (
              <span className="ml-auto shrink-0 text-[12px] font-medium tabular-nums">
                {formatCompactExtraUsage(p.extraUsage, t)}
              </span>
            ) : null}
            {action ? <span className="ml-auto shrink-0">{action}</span> : null}
          </>
        ) : (
          // Why the huge shrink: the window name gives way before the provider name truncates.
          <span className="ml-auto flex shrink-9999 items-center gap-2 whitespace-nowrap">
            {action}
            <UsageReadingTooltip read={() => formatUsageRowReading(p, display, now, t)}>
              <span className={pulseClass}>
                <UsageRosterRowSummary p={p} display={display} now={now} />
              </span>
            </UsageReadingTooltip>
          </span>
        )}
      </div>
      {hasUsage && p.status === 'error' ? <StaleUsageNote p={p} onRetry={onRetry} /> : null}
      {state.detail ? (
        <span className="pl-[30px] text-[11px] break-words text-muted-foreground">
          {state.detail}
        </span>
      ) : null}
      {showDetails && sections.length > 0 ? (
        // Why dimmed: these bars are an old reading, not the account's current usage.
        <div
          className={cn(
            'flex flex-col gap-1.5 pl-[30px]',
            p.status === 'error' && 'opacity-50',
            pulseClass
          )}
        >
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
                blocker={blocked?.get(section.window)}
              />
            )
          })}
        </div>
      ) : showDetails && p.prepaidBalance ? (
        <div className={pulseClass}>
          <PrepaidBalanceRosterSummary balance={p.prepaidBalance} />
        </div>
      ) : null}
      <UsageRowSessionCounts sessions={sessions} />
    </div>
  )
}
