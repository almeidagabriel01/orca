/** Secondary usage pools in the status bar: Claude's Fable and Antigravity's Claude/GPT. */
export const DEFAULT_STATUS_BAR_SHOW_FABLE = true
export const DEFAULT_STATUS_BAR_SHOW_ANTIGRAVITY_CLAUDE_GPT = true

export function normalizeStatusBarShowFable(value: unknown): boolean {
  return value === false ? false : DEFAULT_STATUS_BAR_SHOW_FABLE
}

export function normalizeStatusBarShowAntigravityClaudeGpt(value: unknown): boolean {
  return value === false ? false : DEFAULT_STATUS_BAR_SHOW_ANTIGRAVITY_CLAUDE_GPT
}
