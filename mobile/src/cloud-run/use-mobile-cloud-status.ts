import { useCallback, useSyncExternalStore } from 'react'
import type { AgentSessionStatusSummary } from '../../../src/shared/agent-session/agent-session-wire'
import { mobileStructuredSessionStatusFeed } from '../session/native-chat/agent-session/mobile-structured-session-status-feed'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import type { MobileCloudStatus } from './mobile-cloud-run-requests'

const noop = (): void => {}

export type MobileCloudSummary = AgentSessionStatusSummary & { cloud?: MobileCloudStatus }

/** The chat's row of the computer's status feed; undefined while `sessionId` is null or unlisted. */
export function useMobileSessionSummary(
  client: RpcClient | null,
  sessionId: string | null
): MobileCloudSummary | undefined {
  const feed = client && sessionId ? mobileStructuredSessionStatusFeed(client) : null
  const subscribe = useCallback((listener: () => void) => feed?.subscribe(listener) ?? noop, [feed])
  const read = (): MobileCloudSummary | undefined =>
    sessionId ? feed?.getSnapshot().get(sessionId) : undefined
  return useSyncExternalStore(subscribe, read, read)
}
