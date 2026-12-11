import type { StructuredAgentRuntimeMetadata } from '../../agent-session/installation/structured-agent-runtime-registration-types'

/** Decides which resolver purpose reads a chat's launch account home, or null when the agent keeps
 *  the account its chat was created on. `switch` always resolves the fresh segment's initial home. */
export function launchAccountHomeReadPurpose(
  metadata: Pick<
    StructuredAgentRuntimeMetadata,
    'followsSelectionBeforeFirstTurn' | 'launchFollowsSelection'
  > | null,
  providerHandleCount: number,
  purpose: 'read' | 'identity' | 'switch'
): 'read' | 'identity' | 'catalog' | null {
  const beforeFirstTurn =
    metadata?.followsSelectionBeforeFirstTurn === true && providerHandleCount === 0
  if (purpose !== 'switch' && !metadata?.launchFollowsSelection?.() && !beforeFirstTurn) {
    return null
  }
  return beforeFirstTurn ? 'catalog' : purpose === 'switch' ? 'identity' : purpose
}
