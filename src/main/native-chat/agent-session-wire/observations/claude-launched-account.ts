import type { AgentSessionConversationView } from '../../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { AGENT_CHAT_SYSTEM_ACCOUNT } from '../../../../shared/agent-launch/accounts/agent-chat-account-choice'
import { agentSessionAccountHomePath } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'

/** The Claude account the last launch ran on, from the config folder recorded at launch: a managed
 *  account's `claude-profiles/<id>/home`, else System default. */
export function claudeLaunchedAccount(
  record: Pick<AgentSessionConversationView, 'provider' | 'launchedAccount'> | null
): string | undefined {
  const home = record?.provider === 'claude' ? record.launchedAccount?.accountHome : undefined
  const path = agentSessionAccountHomePath(home ?? null)
  if (!path) {
    return undefined
  }
  return (
    /[\\/]claude-profiles[\\/]([a-zA-Z0-9_-]+)[\\/]home[\\/]?$/.exec(path)?.[1] ??
    AGENT_CHAT_SYSTEM_ACCOUNT
  )
}
