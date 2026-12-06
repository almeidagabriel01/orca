import type { StructuredAgentSessionStatusOwnership } from './structured-agent-session-status-ownership'
import type {
  StatusFeedSession,
  StructuredAgentSessionStatusFeedDeps
} from './structured-agent-session-status-feed-deps'

/** Retain settled children until the next accepted send to reject late revival and allow final outcomes.
 * Live work keeps its owner; provider exit settles unknown, while host release removes all records. */
export function retireSettledChildrenOnNewTurn(
  deps: StructuredAgentSessionStatusFeedDeps,
  ownership: StructuredAgentSessionStatusOwnership,
  acceptedSends: Map<string, string>,
  sessionId: string,
  session: StatusFeedSession,
  acceptedSendKey: string
): void {
  const previous = acceptedSends.get(sessionId)
  acceptedSends.set(sessionId, acceptedSendKey)
  if (previous !== undefined && acceptedSendKey !== previous) {
    ownership.admitChildWork(deps, sessionId, session, [
      { type: 'turn-started', observedAt: deps.now() }
    ])
  }
}
