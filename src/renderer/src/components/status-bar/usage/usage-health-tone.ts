import { getUsageSeverity, type UsageColorRule } from '#shared/agent-usage/pace/usage-pace'
import { SEVERITY_FILL_CLASS } from './usage-pace-caption'

export {
  getUsageHealthTone,
  USAGE_URGENT_PERCENT,
  USAGE_WARNING_PERCENT
} from '#shared/agent-usage/display/usage-percentage-display'

/** Empty track for surfaces whose own background matches or nears `bg-muted`. */
export const STRONG_USAGE_TRACK_CLASS = 'bg-foreground/10'

/** A bar's fill under the user's limits: the same tokens as its number (see usage-pace-caption). */
export function usageBarClass(usedPercent: number, rule: UsageColorRule): string {
  return SEVERITY_FILL_CLASS[getUsageSeverity(usedPercent, rule)]
}
