import {
  getClaudeWslSelectionKey,
  normalizeClaudeAccountSelectionTarget,
  type ClaudeAccountSelectionTarget
} from './runtime-selection'

/** Throws when the requested selection target is not the runtime that owns the account. */
export function assertClaudeAccountRuntimeMatches(
  requestedTarget: ClaudeAccountSelectionTarget,
  ownerTarget: ClaudeAccountSelectionTarget
): void {
  const requested = normalizeClaudeAccountSelectionTarget(requestedTarget)
  const owned = normalizeClaudeAccountSelectionTarget(ownerTarget)
  if (
    requested.runtime !== owned.runtime ||
    (requested.wslDistro !== null &&
      getClaudeWslSelectionKey(requested.wslDistro) !== getClaudeWslSelectionKey(owned.wslDistro))
  ) {
    throw new Error('That Claude account belongs to a different runtime.')
  }
}
