/** Minutes between the owner host's checks for lapsed idle Claude logins; 0 turns renewal off. */
export const CLAUDE_IDLE_RENEWAL_MINUTES_OPTIONS = [0, 5, 15, 60] as const
export const DEFAULT_CLAUDE_IDLE_RENEWAL_MINUTES = 15

export function normalizeClaudeIdleRenewalMinutes(value: unknown): number {
  return (
    CLAUDE_IDLE_RENEWAL_MINUTES_OPTIONS.find((option) => option === value) ??
    DEFAULT_CLAUDE_IDLE_RENEWAL_MINUTES
  )
}
