import type { AgentSessionStatusSummary } from '../../../src/shared/agent-session/agent-session-wire'
import { useCallback, useSyncExternalStore } from 'react'
import { isCloudChatAgent } from '../../../src/shared/agent-launch/cloud/cloud-chat-agent'
import { chatPaneKeySessionId } from '../../../src/shared/agent-session/view/chat-pane-address'
import type { RuntimeWorktreeAgentRow } from '../../../src/shared/worktree/catalog/runtime-worktree-contracts'
import { mobileStructuredSessionStatusFeed } from '../session/native-chat/agent-session/mobile-structured-session-status-feed'
import { useHostClient } from '../transport/connection/host-client-hooks'

const noop = (): void => {}

/** Whether a workspace row holds a cloud chat, and whether its computer can't read that session. The
 *  list's own rows don't say the second, so only a cloud row asks the computer's status feed. */
export function useMobileCloudRowState(
  hostId: string | undefined,
  agents: readonly RuntimeWorktreeAgentRow[] | undefined
): { inCloud: boolean; unreadable: boolean } {
  const cloud = agents?.filter((agent) => agent.agentType && isCloudChatAgent(agent.agentType))
  const inCloud = (cloud?.length ?? 0) > 0
  const { client } = useHostClient(inCloud ? hostId : undefined, { passive: true })
  const feed = client && inCloud ? mobileStructuredSessionStatusFeed(client) : null
  const subscribe = useCallback((listener: () => void) => feed?.subscribe(listener) ?? noop, [feed])
  const read = (): boolean =>
    cloud?.some((agent) => {
      const sessionId = chatPaneKeySessionId(agent.paneKey)
      const summary: AgentSessionStatusSummary | undefined = sessionId
        ? feed?.getSnapshot().get(sessionId)
        : undefined
      return summary?.cloud?.readState === 'unreadable' || summary?.cloud?.sessionMissing === true
    }) ?? false
  return { inCloud, unreadable: useSyncExternalStore(subscribe, read, read) }
}
