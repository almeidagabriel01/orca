import { useAppStoreKey } from '@/store/use-app-store-keys'
import { resolveStatusBarUsageTemplate } from '../../../../../shared/status-bar/status-bar-usage-format'
import {
  buildUsageFormatValues,
  getUsageFormatResetTimestamps,
  renderUsageFormatTemplate
} from './usage-format-template'
import { AlertTriangle } from 'lucide-react'
import { antigravityChatBillingSource } from '@/components/provider-accounts/antigravity-chat-billing-words'
import React from 'react'
import { useSectionOnScreen } from '../../right-sidebar/source-control/panel/section-viewport-presence'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  type UsagePercentageDisplay,
  clampUsedPercent
} from '../../../../../shared/agent-usage/display/usage-percentage-display'
import type { StatusBarUsageMode } from '../../../../../shared/status-bar/status-bar-usage-mode'
import type { StatusBarUsageWindows } from '#shared/status-bar/status-bar-usage-windows'
import { hasUsageData } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import { USAGE_WARNING_PERCENT } from './usage-health-tone'
import { UsageBar } from './usage-meter'
import { UsageErrorAlert, getUsageChipDescription } from './UsageErrorAlert'
import {
  getProviderUsageStatusLabel,
  isUsageStatusNotice,
  isUsageWaitingForCli
} from '../../../../../shared/agent-usage/status-copy/usage-error-copy'
import { getTightestUsageSection, getUsageHeadlineSection } from './usage-headline-sections'
import { getEarlierReadingLabel } from '../../../../../shared/agent-usage/status-copy/earlier-reading-copy'
import { formatUsageChipReading } from './usage-chip-title'
import { UsageReadingTooltip } from './UsageReadingTooltip'
import { ApiSpendChip } from './ApiSpendChip'
import { formatBalanceOnlyLabel, formatCompactExtraUsage } from './format-compact-extra-usage'
import { isExtraUsageShown } from './extra-usage-visibility'
import { useTranslate, useIntlLocale } from '@/i18n/use-translate'
import {
  getStatusBarCountdownResetTimestamps,
  getStatusBarUsageSections
} from '../composition/status-bar-usage-sections'
import { GroupedPoolUsage } from './usage-grouped-pools'
import { formatStatusBarSectionLabel } from './usage-pool-label'
import {
  createPoolGroupLabelIndex,
  isGroupedUsagePool
} from '../../../../../shared/agent-usage/display/grouped-usage-pool'
import { useResetCountdownClock } from '@/components/status-bar/usage/useResetCountdownClock'
import { useNow } from '@/lib/window-activity/use-now'
import { getAccountChipSections } from '../composition/status-bar-usage-chips'
import {
  AccountChipName,
  AccountUsageChip,
  formatAccountChipReading,
  formatReadOn,
  type UsageReadOn
} from './account-usage-chip'
import {
  getReadingPace,
  getWindowSeverity,
  paceTickPercent,
  SEVERITY_FILL_CLASS
} from './usage-pace-caption'
import { useUsageColorRule } from './use-usage-color-rule'
import { ChipWindow } from './usage-pace-line'
import { UsageActivityRing } from './usage-agent-sessions-view'
import type { UsageAgentSession } from './usage-account-sessions'

const CALM_STALE_USAGE_MAX_AGE_MS = 30 * 60_000

// Share badge markup and data detection between the roster trigger and provider details.
export function ProviderLetterBadge({ p }: { p: ProviderRateLimits }): React.JSX.Element {
  const hasData = hasUsageData(p)
  return (
    <span className="inline-flex items-center gap-1 text-muted-foreground">
      <span
        className={`inline-block h-2 w-2 rounded-full ${hasData ? 'bg-muted-foreground/60' : 'bg-muted-foreground/30'}`}
      />
      {getProviderLetter(p.provider)}
    </span>
  )
}

/**
 * A provider at 80%+ used keeps its chip when the status bar runs out of room, whatever % display
 * the user chose. Why 80: the status bar's original threshold; it drives collapsing, not color.
 */
export function isUsageUrgent(p: ProviderRateLimits): boolean {
  const tightest = getTightestUsageSection(p, undefined, 'all')
  return tightest !== null && clampUsedPercent(tightest.window.usedPercent) >= USAGE_WARNING_PERCENT
}

function getProviderLetter(provider: ProviderRateLimits['provider']): string {
  switch (provider) {
    case 'claude':
      return 'C'
    case 'gemini':
      return 'G'
    case 'opencode-go':
      return 'O'
    case 'kimi':
      return 'K'
    case 'antigravity':
      return 'A'
    case 'minimax':
      return 'M'
    case 'grok':
      return 'R'
    case 'cursor':
      return 'U'
    case 'copilot':
      return 'P'
    case 'zcode':
      return 'Z'
    case 'muse':
      return 'S'
    case 'deepseek':
      return 'D'
    case 'mistral-vibe':
      return 'V'
    case 'codex':
      return 'X'
  }
}

// Treat 99.5% as capped to tolerate rounding before revealing spendable overage.
function CustomUsageText({
  template,
  limits,
  display,
  now
}: {
  template: string
  limits: ProviderRateLimits
  display: UsagePercentageDisplay
  now?: number
}): React.JSX.Element {
  const locale = useIntlLocale()
  const t = useTranslate()
  return (
    <span className="whitespace-pre tabular-nums">
      {renderUsageFormatTemplate(
        template,
        buildUsageFormatValues(limits, { display, now, locale, t })
      )}
    </span>
  )
}

type ProviderSegmentProps = {
  p: ProviderRateLimits | null
  /** Narrow bar: one percentage per window, no mini bar or status text. */
  compact?: boolean
  display: UsagePercentageDisplay
  mode?: StatusBarUsageMode
  /** Which windows to display in the status bar: both, session only, or weekly only. */
  windows?: StatusBarUsageWindows
  /** Show Claude's secondary Fable pool in the status bar. */
  showFable?: boolean
  /** Show Antigravity's secondary Claude/GPT pool in the status bar. */
  showAntigravityClaudeGpt?: boolean
  /** The user's usage setting; the compact look follows it, not the width-driven `mode`. */
  barMode?: StatusBarUsageMode
  countdownActive?: boolean
  /** With 'All accounts', the account's short name; the chip then reads as one account. */
  accountLabel?: string
  /** The account the owning host has selected for this provider; said in the hover text. */
  selected?: boolean
  /** Agents billing this chip's account; working or waiting ones ring its icon. */
  sessions?: readonly UsageAgentSession[]
  /** A reading from another host: the hover text says where and when. */
  readOn?: UsageReadOn
  /** An extra line of hover text. */
  note?: string
  /** Off-layout copy read only for its width. */
  measuring?: boolean
}

/** A chip in the clipping status bar row, with its hover text: clipped chips stop their countdown wakes. */
export function ClippedRowProviderSegment({
  hostLabel,
  ...props
}: ProviderSegmentProps & {
  p: ProviderRateLimits
  /** Remote host the readings come from. */
  hostLabel?: string
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const [ref, onScreen] = useSectionOnScreen('viewport')
  const { p, display, mode, accountLabel, selected = false, readOn, note } = props
  const read = (): string =>
    [
      accountLabel === undefined
        ? formatUsageChipReading(p, display, t, intlLocale, { groups: mode === 'verbose' })
        : formatAccountChipReading(p, { accountLabel, selected, display, locale: intlLocale }, t),
      note,
      readOn && formatReadOn(readOn, t),
      hostLabel
    ]
      .filter(Boolean)
      .join('\n')
  const line = (
    <span ref={ref} className="inline-flex items-center">
      <ProviderSegment {...props} countdownActive={onScreen} />
    </span>
  )
  return <UsageReadingTooltip read={read}>{line}</UsageReadingTooltip>
}

export function ProviderSegment(props: ProviderSegmentProps): React.JSX.Element {
  const segment = <ProviderSegmentBody {...props} />
  return props.accountLabel === undefined || !props.p ? (
    segment
  ) : (
    <AccountUsageChip>{segment}</AccountUsageChip>
  )
}

function ProviderSegmentBody({
  p,
  compact = false,
  display,
  mode = 'verbose',
  windows,
  showFable,
  showAntigravityClaudeGpt,
  barMode = mode,
  countdownActive = true,
  measuring = false,
  accountLabel,
  sessions
}: ProviderSegmentProps): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const provider = p?.provider ?? 'claude'
  const isAccountChip = accountLabel !== undefined
  const icon = (
    <>
      <UsageActivityRing provider={provider} sessions={sessions} />
      {isAccountChip ? <AccountChipName label={accountLabel} /> : null}
    </>
  )
  const usageFormat = useAppStoreKey('statusBarUsageFormat')
  const storeUsageWindows = useAppStoreKey('statusBarUsageWindows')
  const storeShowFable = useAppStoreKey('statusBarShowFable')
  const storeShowAntigravityClaudeGpt = useAppStoreKey('statusBarShowAntigravityClaudeGpt')
  const activeWindows = windows ?? storeUsageWindows
  const activePools = {
    showFable: showFable ?? storeShowFable,
    showAntigravityClaudeGpt: showAntigravityClaudeGpt ?? storeShowAntigravityClaudeGpt
  }
  const colorRule = useUsageColorRule()
  const template = resolveStatusBarUsageTemplate(usageFormat, provider)
  const statusLabel = p ? getProviderUsageStatusLabel(p, t) : ''
  // Why: not a problem; the CLI updates its own login the next time it runs.
  const calm = p ? isUsageWaitingForCli(p) : false
  const calmClock = useNow(60_000, calm && p?.status === 'error')
  const tightest = p
    ? mode === 'compact' || p.provider === 'antigravity' || p.provider === 'claude'
      ? getUsageHeadlineSection(p, t, 'all')
      : getTightestUsageSection(p, t, 'all')
    : null
  const accountSections =
    isAccountChip && p ? getAccountChipSections(p, mode, t, activeWindows, activePools) : null
  // Why: an account chip's narrow form drops its window names; its tooltip still spells them out.
  const showLabels = isAccountChip ? !compact : mode === 'verbose' || !compact
  // Why: gate only the clock, never the label, so visibility can't change width and re-trigger itself.
  const sessionResetAt =
    accountSections?.find((section) => section.key === 'session')?.window.resetsAt ??
    p?.session?.resetsAt
  const now = useResetCountdownClock(
    !p
      ? []
      : template
        ? getUsageFormatResetTimestamps(p)
        : // Why: a wide account chip shows its session reset, which must count down.
          isAccountChip && showLabels
          ? [sessionResetAt]
          : getStatusBarCountdownResetTimestamps(p, mode),
    countdownActive
  )
  const activeNow = countdownActive ? now : undefined
  // Why: measuring copies have no clock, so they measure the widest form a lifting block returns to.
  const sections =
    accountSections ??
    getStatusBarUsageSections(p, mode, t, activeWindows, activePools, activeNow, !measuring)
  const groupedBuckets = sections.map((section) => section.window).filter(isGroupedUsagePool)

  const compactBar = barMode === 'compact'
  const chipClass = compactBar
    ? 'inline-flex items-center gap-[5px]'
    : 'inline-flex items-center gap-1.5'
  const hasData = p ? hasUsageData(p) || Boolean(p.apiSpend) : false

  // Why static: unfocused windows never poll, so a pending chip's pulse would redraw the compositor indefinitely.
  if (!p || p.status === 'idle' || (p.status === 'fetching' && !hasData)) {
    return (
      <span className={`${chipClass} text-muted-foreground`}>
        {icon}
        <span>{provider === 'antigravity' ? '--' : '···'}</span>
      </span>
    )
  }

  const description = getUsageChipDescription(p, t)

  // Why before "--": an API-key login has no plan windows, so today's spend from local logs stands in.
  if (p.apiSpend) {
    return (
      <ApiSpendChip
        p={p}
        spend={p.apiSpend}
        className={chipClass}
        compact={compact}
        compactBar={compactBar}
      />
    )
  }

  const billing = antigravityChatBillingSource(p.usageMetadata?.chatBilledMethod, t)
  if (billing) {
    return (
      <span className={chipClass}>
        {icon}
        <span>{compact ? billing.short : billing.name}</span>
      </span>
    )
  }

  if (p.status === 'unavailable') {
    return (
      <span className={`${chipClass} text-muted-foreground`}>
        {icon}
        <span>--</span>
      </span>
    )
  }

  if (description) {
    // Why "--", not the alert: not set up, unavailable and similar states are not failures to fix.
    if (isUsageStatusNotice(p)) {
      return (
        <span className={`${chipClass} text-muted-foreground`}>
          {icon}
          <span>--</span>
        </span>
      )
    }
    return (
      <span className={`${chipClass} text-muted-foreground`}>
        {icon}
        <UsageErrorAlert label={description} />
      </span>
    )
  }

  // Why text: only a calm CLI wait reaches here, and it is not a problem to flag.
  if (p.status === 'error' && !hasData) {
    return (
      <span className={`${chipClass} text-muted-foreground`}>
        {icon}
        {!compact && <span className="text-[11px] font-medium">{statusLabel}</span>}
      </span>
    )
  }

  // Why: calm is honest only while the kept bars are recent; old ones still deserve the warning.
  // A notice (e.g. no subscription) is not a failure, so its kept bars never carry the alert.
  const earlierReading = getEarlierReadingLabel(p, t, intlLocale)
  const isStale =
    earlierReading !== null ||
    (p.status === 'error' &&
      !isUsageStatusNotice(p) &&
      (!calm || calmClock - p.updatedAt > CALM_STALE_USAGE_MAX_AGE_MS))
  const showBalance = isExtraUsageShown(p, sections.length > 0)
  // Why the first window: the bar sits beside that number, so it must show the same window.
  const barWindow = sections[0]?.window ?? tightest?.window
  const showGroupedPools =
    !isAccountChip &&
    mode === 'verbose' &&
    groupedBuckets.length > 0 &&
    groupedBuckets.length === sections.length
  const sectionPoolLabels =
    !template && !showGroupedPools && mode !== 'compact' && p.buckets?.length
      ? createPoolGroupLabelIndex(p.buckets)
      : undefined

  const balanceLabel = sections.length === 0 ? formatBalanceOnlyLabel(p, t) : ''

  return (
    <span className={chipClass}>
      {icon}
      {!template && !isAccountChip && mode === 'verbose' && barWindow && !compact ? (
        <UsageBar
          usedPercent={barWindow.usedPercent}
          display={display}
          trackClassName="bg-foreground/20"
          className="h-[6px] w-[48px] shrink-0"
          fillClassName={SEVERITY_FILL_CLASS[getWindowSeverity(barWindow, colorRule)]}
          paceTickPercent={paceTickPercent(getReadingPace(p, barWindow, now), display)}
        />
      ) : null}
      {template ? (
        <CustomUsageText template={template} limits={p} display={display} now={activeNow} />
      ) : showGroupedPools ? (
        <GroupedPoolUsage
          visibleBuckets={groupedBuckets}
          allBuckets={p.buckets ?? []}
          display={display}
          now={activeNow}
        />
      ) : balanceLabel ? (
        <span className={compactBar ? 'tabular-nums text-foreground' : 'tabular-nums'}>
          {balanceLabel}
        </span>
      ) : (
        sections.map((section, index) => (
          <ChipWindow
            key={section.key}
            p={p}
            section={section}
            divider={index > 0}
            label={
              mode === 'compact'
                ? (section.windowLabel ?? section.label)
                : isAccountChip
                  ? section.label
                  : formatStatusBarSectionLabel(p, section, activeNow, t, sectionPoolLabels)
            }
            display={display}
            now={now}
            showLabel={showLabels && section.label !== '' && !(compactBar && section.labelFirst)}
            wide={isAccountChip && mode === 'verbose' && !compact}
            short={compact}
            compact={compactBar}
          />
        ))
      )}
      {!template && showBalance && p.extraUsage ? (
        <>
          <span className="text-muted-foreground">·</span>
          <span className="tabular-nums">{formatCompactExtraUsage(p.extraUsage, t)}</span>
        </>
      ) : null}
      {isStale && <AlertTriangle size={11} className="text-muted-foreground/80" />}
    </span>
  )
}
