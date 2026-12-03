import type {
  ProviderRateLimits,
  RateLimitWindow
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { StatusBarUsageMode } from '../../../../../shared/status-bar/status-bar-usage-mode'
import type { StatusBarUsageWindows } from '../../../../../shared/status-bar/status-bar-usage-windows'
import { WEEKLY_WINDOW_MINUTES } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import { isCursorUsageBucket } from '../../../../../shared/agent-usage/rate-limits/cursor-usage-buckets'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { formatRateLimitWindowChipLabel } from '../../../../../shared/agent-usage/rate-limits/rate-limit-window-label'
import { getUsageHeadlineSection, isScopedUsageWindow } from '../usage/usage-headline-sections'
import { USAGE_WARNING_PERCENT } from '../usage/usage-health-tone'
import { clampUsedPercent } from '../../../../../shared/agent-usage/display/usage-percentage-display'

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

export function getStatusBarUsageSections(
  p: ProviderRateLimits | null,
  mode: StatusBarUsageMode,
  t: Translate = translate,
  windows: StatusBarUsageWindows = 'both'
): StatusBarUsageSection[] {
  if (!p || p.status === 'idle' || p.status === 'unavailable') {
    return []
  }
  if (mode === 'compact') {
    // Why 'all': the status bar keeps its original headline, Fable included.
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
  if (p.buckets?.length) {
    // Antigravity pool names vary by account tier.
    const buckets = p.buckets.filter(
      (bucket) => p.provider === 'antigravity' || isCursorUsageBucket(bucket.name)
    )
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
    return fallback
      ? [{ key: 'fallback', window: fallback, label: formatRateLimitWindowChipLabel(fallback) }]
      : []
  }
  return filterUsageSectionsByWindow(
    [
      p.session
        ? { key: 'session', window: p.session, label: formatRateLimitWindowChipLabel(p.session) }
        : null,
      p.weekly
        ? { key: 'weekly', window: p.weekly, label: formatRateLimitWindowChipLabel(p.weekly) }
        : null,
      p.fableWeekly
        ? {
            key: 'fableWeekly',
            window: p.fableWeekly,
            label: t('auto.components.status.bar.StatusBar.a79c64f87e', 'Fable')
          }
        : null,
      // Monthly-only providers keep their limit inline; other plans show it in the details.
      p.monthly && !p.session && !p.weekly
        ? { key: 'monthly', window: p.monthly, label: formatRateLimitWindowChipLabel(p.monthly) }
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

/** Chip sections for an account chip: fixed window names, so each number says what it measures. */
export function getAccountChipSections(
  p: ProviderRateLimits,
  mode: StatusBarUsageMode,
  t: Translate = translate,
  windows: StatusBarUsageWindows = 'both'
): StatusBarUsageSection[] {
  const sessionWindow =
    p.session ??
    (p.provider === 'antigravity' && p.buckets?.length
      ? tightestBucket(
          p.buckets.filter(
            (bucket) => bucket.windowMinutes > 0 && bucket.windowMinutes < WEEKLY_WINDOW_MINUTES
          )
        )
      : null)
  const weeklyWindow =
    p.weekly ??
    (p.provider === 'antigravity' && p.buckets?.length
      ? tightestBucket(p.buckets.filter((bucket) => bucket.windowMinutes >= WEEKLY_WINDOW_MINUTES))
      : null)
  if (!sessionWindow && !weeklyWindow) {
    return getStatusBarUsageSections(p, mode, t, windows)
  }
  if (mode === 'compact') {
    if (windows === 'session' && sessionWindow) {
      return [
        {
          key: 'session',
          window: sessionWindow,
          label: t('auto.components.status.bar.tooltip.94038ad2fa', 'Session'),
          labelFirst: true
        }
      ]
    }
    if (windows === 'weekly' && weeklyWindow) {
      return [
        {
          key: 'weekly',
          window: weeklyWindow,
          label: t('auto.components.status.bar.tooltip.252c096536', 'Weekly'),
          labelFirst: true
        }
      ]
    }
    const headline = getUsageHeadlineSection(p, t)
    return headline ? [{ key: 'headline', ...headline }] : []
  }
  const sections: StatusBarUsageSection[] = []
  if (sessionWindow) {
    sections.push({
      key: 'session',
      window: sessionWindow,
      label: t('auto.components.status.bar.tooltip.94038ad2fa', 'Session'),
      labelFirst: true
    })
  }
  if (weeklyWindow) {
    sections.push({
      key: 'weekly',
      window: weeklyWindow,
      label: t('auto.components.status.bar.tooltip.252c096536', 'Weekly'),
      labelFirst: true
    })
  }
  if (
    windows === 'both' &&
    p.fableWeekly &&
    clampUsedPercent(p.fableWeekly.usedPercent) >= USAGE_WARNING_PERCENT
  ) {
    sections.push({
      key: 'fableWeekly',
      window: p.fableWeekly,
      label: t('auto.components.status.bar.StatusBar.a79c64f87e', 'Fable'),
      labelFirst: true
    })
  }
  return filterUsageSectionsByWindow(sections, windows)
}
