import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import { agentHostName } from '../../../../../../shared/agent-launch/catalog/agent-host-name'
import type { NativeChatTextBlock } from '../../../../../../shared/native-chat/native-chat-types'

type AgentNames = { agentName?: string; hostAgentName?: string }

/** A switched chat's old notice belongs to the agent that ran then, not the chat's current one. */
export function nativeChatNoticeAgentNames(
  { chatAgent }: NativeChatTextBlock,
  chat: AgentNames
): AgentNames {
  return chatAgent
    ? { agentName: structuredAgentLabel(chatAgent), hostAgentName: agentHostName(chatAgent) }
    : chat
}
