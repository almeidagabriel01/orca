/** Which usage windows the status bar shows: both session and weekly, session only, or weekly only. */
export type StatusBarUsageWindows = 'both' | 'session' | 'weekly'

export const DEFAULT_STATUS_BAR_USAGE_WINDOWS: StatusBarUsageWindows = 'both'

export function normalizeStatusBarUsageWindows(value: unknown): StatusBarUsageWindows {
  return value === 'session' || value === 'weekly' ? value : DEFAULT_STATUS_BAR_USAGE_WINDOWS
}
