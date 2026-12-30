import {
  clampUsedPercent,
  getDisplayedUsagePercentage,
  type UsagePercentageDisplay
} from '#shared/agent-usage/display/usage-percentage-display'
import {
  DEFAULT_USAGE_COLOR_RULE,
  getUsageSeverity,
  type UsageColorRule
} from '#shared/agent-usage/pace/usage-pace'
import { SEVERITY_FILL_CLASS } from './usage-pace-caption'

export { USAGE_WARNING_PERCENT } from '#shared/agent-usage/display/usage-percentage-display'

type UsageFillTone = 'plain' | 'healthy' | 'warning' | 'urgent' | 'spent'

const SEVERITY_TONE = { calm: 'healthy', watch: 'warning', critical: 'urgent' } as const

/** Empty track for surfaces whose own background matches or nears `bg-muted`. */
export const STRONG_USAGE_TRACK_CLASS = 'bg-foreground/10'

/** 'health' colors by the user's limits; 'plain' keeps a dimmed limit neutral. */
export type UsageBarTone = 'health' | 'plain'

/** A bar's fill under the user's limits: the same tokens as its number (see usage-pace-caption). */
export function usageBarClass(usedPercent: number, rule: UsageColorRule): string {
  return SEVERITY_FILL_CLASS[getUsageSeverity(usedPercent, rule)]
}

/** Rounded like the label, so a limit is spent exactly when its number reads 100%. */
export function isUsageSpent(usedPercent: number): boolean {
  return clampUsedPercent(usedPercent) >= 100
}

/** A blocked window is grey and dimmed, unless it is itself spent where spent limits fill their bar. */
export function isUsageDimmed(
  usedPercent: number,
  blocked: boolean,
  fullWhenSpent: boolean
): boolean {
  return blocked && !(fullWhenSpent && isUsageSpent(usedPercent))
}

/** A bar's color and width in %; null when the provider sent no number. */
export function usageFill(
  usedPercent: number,
  display: UsagePercentageDisplay,
  tone: UsageBarTone = 'health',
  /** An empty bar in Left would hide the one limit that matters. */
  fullWhenSpent = false,
  rule: UsageColorRule = DEFAULT_USAGE_COLOR_RULE
): { tone: UsageFillTone; width: number; className: string } | null {
  if (!Number.isFinite(usedPercent)) {
    return null
  }
  const width = getDisplayedUsagePercentage(usedPercent, display)
  if (tone === 'plain') {
    return { tone: 'plain', width, className: SEVERITY_FILL_CLASS.calm }
  }
  const className = usageBarClass(usedPercent, rule)
  if (isUsageSpent(usedPercent)) {
    return { tone: 'spent', width: fullWhenSpent ? 100 : width, className }
  }
  return { tone: SEVERITY_TONE[getUsageSeverity(usedPercent, rule)], width, className }
}
