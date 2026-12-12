import type { RateLimitWindow } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { StatusBarUsageWindows } from '../../../../../shared/status-bar/status-bar-usage-windows'
import { WEEKLY_WINDOW_MINUTES } from '../../../../../shared/agent-usage/display/usage-provider-windows'

export type StatusBarSecondaryPoolOptions = {
  showFable?: boolean
  showAntigravityClaudeGpt?: boolean
}

/** The fork's window filter: keeps the session or weekly sections, or all when none match. */
export function filterUsageSectionsByWindow<T extends { key: string; window: RateLimitWindow }>(
  sections: readonly T[],
  windows: StatusBarUsageWindows
): T[] {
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
