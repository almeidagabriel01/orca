import type {
  ProviderRateLimits,
  RateLimitWindow
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { StatusBarUsageMode } from '../../../../../shared/status-bar/status-bar-usage-mode'
import type { StatusBarUsageWindows } from '../../../../../shared/status-bar/status-bar-usage-windows'
import { WEEKLY_WINDOW_MINUTES } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import { isCursorUsageBucket } from '../../../../../shared/agent-usage/rate-limits/cursor-usage-buckets'
import { COPILOT_AIC_BUCKET_NAME } from '../../../../../shared/agent-usage/rate-limits/copilot-usage-buckets'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { validResetAt } from '../../../../../shared/agent-usage/rate-limits/rate-limit-reset-format'
import { formatWindowLabel } from '../../../../../shared/agent-usage/rate-limits/rate-limit-window-label'
import { formatCompactResetDuration } from '../usage/rate-limit-window-localized-label'
import { getUsageHeadlineSection, isScopedUsageWindow } from '../usage/usage-headline-sections'
import { clampUsedPercent } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import {
  formatPoolGroupLabel,
  isGroupedUsagePool
} from '../../../../../shared/agent-usage/display/grouped-usage-pool'
import { USAGE_WARNING_PERCENT } from '../usage/usage-health-tone'

export type StatusBarUsageSection = {
  key: string
  window: RateLimitWindow
  label: string
  labelFirst?: boolean
}

export function filterUsageSectionsByWindow(
  sections: readonly StatusBarUsageSection[],
  windows: StatusBarUsageWindows
): StatusBarUsageSection[] {
  if (windows === 'both' || sections.length === 0) {
    return [...sections]
  }
  const filtered = sections.filter((section) =>
    windows === 'session'
      ? section.key === 'session' ||
        (section.window.windowMinutes > 0 && section.window.windowMinutes < WEEKLY_WINDOW_MINUTES)
      : section.key === 'weekly' || section.window.windowMinutes >= WEEKLY_WINDOW_MINUTES
  )
  return filtered.length > 0 ? filtered : [...sections]
}

const STATUS_BAR_BUCKET_NAMES = new Set(['Flash', 'Pro', '1.5 Pro'])

function getHeadlineSections(p: ProviderRateLimits, t: Translate): StatusBarUsageSection[] {
  // Why 'all': the status bar keeps Claude Fable in its headline, while Cursor/Copilot/Antigravity still pick their primary pool.
  const headline = getUsageHeadlineSection(p, t, 'all')
  if (!headline) {
    return []
  }
  // Why: named pools read "Cursor Models 64%" in Detailed, so Compact keeps that order.
  const isNamedBucket = p.buckets?.some((bucket) => bucket === headline.window) ?? false
  // Why: Compact shows the percent only; names (Fable, pools) stay, reset countdowns live in the tooltip.
  const isTimeWindow =
    !isNamedBucket &&
    !isScopedUsageWindow(p, headline.window) &&
    [p.session, p.weekly, p.monthly].includes(headline.window)
  return [
    {
      key: 'headline',
      ...headline,
      label: isTimeWindow ? '' : headline.label,
      labelFirst: isNamedBucket
    }
  ]
}

function formatSectionWindowLabel(window: RateLimitWindow, t: Translate, now: number): string {
  const resetsAt = validResetAt(window.resetsAt)
  return resetsAt == null
    ? formatWindowLabel(window.windowMinutes)
    : formatCompactResetDuration(resetsAt - now, t)
}

function getRenderedStatusBarBuckets(
  p: ProviderRateLimits
): NonNullable<ProviderRateLimits['buckets']> {
  if (!p.buckets?.length) {
    return []
  }
  // Antigravity pool names vary by account tier; Gemini's experimental pools stay hidden.
  return p.buckets.filter(
    (bucket) =>
      p.provider === 'antigravity' ||
      STATUS_BAR_BUCKET_NAMES.has(bucket.name) ||
      isCursorUsageBucket(bucket.name) ||
      (p.provider === 'copilot' && bucket.name === COPILOT_AIC_BUCKET_NAME)
  )
}

/** Reset timestamps whose countdown text is actually rendered inline by this chip in verbose mode. */
export function getStatusBarCountdownResetTimestamps(
  p: ProviderRateLimits | null,
  mode: StatusBarUsageMode
): (number | null | undefined)[] {
  if (!p || mode !== 'verbose' || p.status === 'idle' || p.status === 'unavailable') {
    return []
  }
  if (p.buckets?.length) {
    const buckets = getRenderedStatusBarBuckets(p)
    if (buckets.length > 0) {
      return buckets
        .filter(
          (bucket) =>
            isGroupedUsagePool(bucket) &&
            clampUsedPercent(bucket.usedPercent) >= USAGE_WARNING_PERCENT
        )
        .map((bucket) => bucket.resetsAt)
    }
    const fallback = p.session ?? p.monthly ?? p.weekly
    return fallback ? [fallback.resetsAt] : []
  }
  return [
    p.session?.resetsAt,
    p.weekly?.resetsAt,
    !p.session && !p.weekly ? p.monthly?.resetsAt : null
  ]
}

export function getStatusBarUsageSections(
  p: ProviderRateLimits | null,
  mode: StatusBarUsageMode,
  t: Translate = translate,
  windows: StatusBarUsageWindows = 'both',
  secondaryPools: StatusBarSecondaryPoolOptions = {},
  now: number = Date.now()
): StatusBarUsageSection[] {
  if (!p || p.status === 'idle' || p.status === 'unavailable') {
    return []
  }
  if (mode === 'compact') {
    return getHeadlineSections(p, t)
  }
  const showFable = secondaryPools.showFable ?? true
  const showAntigravityClaudeGpt = secondaryPools.showAntigravityClaudeGpt ?? true
  if (p.buckets?.length) {
    const rawBuckets = getRenderedStatusBarBuckets(p)
    const geminiBuckets =
      p.provider === 'antigravity' && !showAntigravityClaudeGpt
        ? rawBuckets.filter((bucket) => (bucket.group ?? '').toLowerCase().startsWith('gemini'))
        : []
    const buckets = geminiBuckets.length > 0 ? geminiBuckets : rawBuckets
    if (buckets.length > 0) {
      return filterUsageSectionsByWindow(
        buckets.map((bucket) => ({
          key: bucket.name,
          window: bucket,
          label: bucket.name,
          labelFirst: true
        })),
        windows
      )
    }
    const fallback = p.session ?? p.monthly ?? p.weekly
    // Why: Copilot Free has no AIC bucket, so show its Chat/Completions headline, not an unlabeled bar.
    return fallback
      ? [{ key: 'fallback', window: fallback, label: formatSectionWindowLabel(fallback, t, now) }]
      : getHeadlineSections(p, t)
  }
  return filterUsageSectionsByWindow(
    [
      p.session
        ? { key: 'session', window: p.session, label: formatSectionWindowLabel(p.session, t, now) }
        : null,
      p.weekly
        ? { key: 'weekly', window: p.weekly, label: formatSectionWindowLabel(p.weekly, t, now) }
        : null,
      showFable && p.fableWeekly
        ? {
            key: 'fableWeekly',
            window: p.fableWeekly,
            label: t('auto.components.status.bar.StatusBar.a79c64f87e', 'Fable')
          }
        : null,
      // Monthly-only providers keep their limit inline; other plans show it in the details.
      p.monthly && !p.session && !p.weekly
        ? { key: 'monthly', window: p.monthly, label: formatSectionWindowLabel(p.monthly, t, now) }
        : null
    ].filter((section) => section !== null),
    windows
  )
}

function tightestBucket(
  buckets: readonly NonNullable<ProviderRateLimits['buckets']>[number][]
): NonNullable<ProviderRateLimits['buckets']>[number] | null {
  let best: NonNullable<ProviderRateLimits['buckets']>[number] | null = null
  for (const bucket of buckets) {
    if (!best || clampUsedPercent(bucket.usedPercent) > clampUsedPercent(best.usedPercent)) {
      best = bucket
    }
  }
  return best
}

export type StatusBarSecondaryPoolOptions = {
  showFable?: boolean
  showAntigravityClaudeGpt?: boolean
}

/** Chip sections for an account chip: fixed window names, so each number says what it measures. */
export function getAccountChipSections(
  p: ProviderRateLimits,
  mode: StatusBarUsageMode,
  t: Translate = translate,
  windows: StatusBarUsageWindows = 'both',
  secondaryPools: StatusBarSecondaryPoolOptions = {},
  now: number = Date.now()
): StatusBarUsageSection[] {
  const showFable = secondaryPools.showFable ?? true
  const showAntigravityClaudeGpt = secondaryPools.showAntigravityClaudeGpt ?? true
  const agyBuckets = p.provider === 'antigravity' && p.buckets?.length ? p.buckets : []
  const geminiBuckets = agyBuckets.filter((b) => (b.group ?? '').toLowerCase().startsWith('gemini'))
  const primaryAgyBuckets = geminiBuckets.length > 0 ? geminiBuckets : agyBuckets
  const secondaryAgyBuckets =
    geminiBuckets.length > 0
      ? agyBuckets.filter((b) => b.group && !b.group.toLowerCase().startsWith('gemini'))
      : []

  const sessionWindow =
    p.session ??
    (primaryAgyBuckets.length > 0
      ? tightestBucket(
          primaryAgyBuckets.filter(
            (bucket) => bucket.windowMinutes > 0 && bucket.windowMinutes < WEEKLY_WINDOW_MINUTES
          )
        )
      : null)
  const weeklyWindow =
    p.weekly ??
    (primaryAgyBuckets.length > 0
      ? tightestBucket(
          primaryAgyBuckets.filter((bucket) => bucket.windowMinutes >= WEEKLY_WINDOW_MINUTES)
        )
      : null)
  if (!sessionWindow && !weeklyWindow) {
    return getStatusBarUsageSections(p, mode, t, windows, secondaryPools, now)
  }
  const sessionLabel = t('components.status-bar.usage.windows.sessionChip', '5h')
  const weeklyLabel = t('components.status-bar.usage.windows.weeklyChip', '7d')
  if (mode === 'compact') {
    if (windows === 'session' && sessionWindow) {
      return [{ key: 'session', window: sessionWindow, label: sessionLabel, labelFirst: true }]
    }
    if (windows === 'weekly' && weeklyWindow) {
      return [{ key: 'weekly', window: weeklyWindow, label: weeklyLabel, labelFirst: true }]
    }
    const headline = getUsageHeadlineSection(p, t)
    return headline ? [{ key: 'headline', ...headline }] : []
  }
  const sections: StatusBarUsageSection[] = []
  if (sessionWindow) {
    sections.push({
      key: 'session',
      window: sessionWindow,
      label: sessionLabel,
      labelFirst: true
    })
  }
  if (weeklyWindow) {
    sections.push({
      key: 'weekly',
      window: weeklyWindow,
      label: weeklyLabel,
      labelFirst: true
    })
  }
  if (showFable && p.fableWeekly) {
    sections.push({
      key: 'fableWeekly',
      window: p.fableWeekly,
      label: t('auto.components.status.bar.StatusBar.a79c64f87e', 'Fable'),
      labelFirst: true
    })
  }
  if (showAntigravityClaudeGpt && secondaryAgyBuckets.length > 0) {
    const secondarySession = tightestBucket(
      secondaryAgyBuckets.filter(
        (bucket) => bucket.windowMinutes > 0 && bucket.windowMinutes < WEEKLY_WINDOW_MINUTES
      )
    )
    const secondaryWeekly = tightestBucket(
      secondaryAgyBuckets.filter((bucket) => bucket.windowMinutes >= WEEKLY_WINDOW_MINUTES)
    )
    const groupName = formatPoolGroupLabel(secondaryAgyBuckets[0]!.group!, agyBuckets)
    if (secondarySession) {
      sections.push({
        key: 'secondary-session',
        window: secondarySession,
        label: `${groupName} ${sessionLabel}`.trim(),
        labelFirst: true
      })
    }
    if (secondaryWeekly) {
      sections.push({
        key: 'secondary-weekly',
        window: secondaryWeekly,
        label: `${groupName} ${weeklyLabel}`.trim(),
        labelFirst: true
      })
    }
  }
  return filterUsageSectionsByWindow(sections, windows)
}
