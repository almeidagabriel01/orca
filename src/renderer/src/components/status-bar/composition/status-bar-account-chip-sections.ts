import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { StatusBarUsageMode } from '../../../../../shared/status-bar/status-bar-usage-mode'
import type { StatusBarUsageWindows } from '../../../../../shared/status-bar/status-bar-usage-windows'
import { WEEKLY_WINDOW_MINUTES } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { getUsageHeadlineSection } from '../usage/usage-headline-sections'
import { clampUsedPercent } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import { formatPoolGroupLabel } from '../../../../../shared/agent-usage/display/grouped-usage-pool'
import { getStatusBarUsageSections, type StatusBarUsageSection } from './status-bar-usage-sections'
import {
  filterUsageSectionsByWindow,
  type StatusBarSecondaryPoolOptions
} from './status-bar-usage-window-filter'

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
