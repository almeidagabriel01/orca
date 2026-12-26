import { isTuiAgent } from '../../agent-launch/catalog/tui-agent-config'
import { agentHostName } from '../../agent-launch/catalog/agent-host-name'
import type { AgentJournalRenderItem } from '../journal/agent-session-journal-types'
import { readAgentJournalTurn } from '../lifecycle/records/agent-session-turn-record'

type AgentSwitch = { fromAgent: string; toAgent: string }

function agentSwitch({ body }: AgentJournalRenderItem): AgentSwitch | undefined {
  return body.kind === 'status' ? (body.harnessSwitch ?? body.agentSwitch) : undefined
}

function agentOfKey({ itemId }: AgentJournalRenderItem): string | undefined {
  const [provider, agent] = itemId.split(':', 2)
  return provider === 'legacy' ? agent : provider === 'orca' ? undefined : provider
}

/** The agent the chat ran at each row, by index; null when every row is the current agent's. */
export function agentSessionRowAgents(
  items: readonly AgentJournalRenderItem[],
  currentAgentName: string | undefined
): readonly string[] | null {
  let agent = items.map(agentSwitch).find((row) => row !== undefined)?.fromAgent
  if (agent === undefined) {
    // An older page can hold no switch; its provider rows still name the agent.
    agent = items.map(agentOfKey).find((known) => known !== undefined)
    if (agent === undefined || !isTuiAgent(agent) || agentHostName(agent) === currentAgentName) {
      return null
    }
  }
  return items.map((item) => (agent = agentSwitch(item)?.toAgent ?? agent!))
}

/** Only the client's projection names it; the journal never stores or sends it. */
type RowWithAgent = AgentJournalRenderItem & { chatAgent: string }

const stamped = new WeakMap<AgentJournalRenderItem, RowWithAgent>()

/** The agent `withRowAgent` named; absent in a chat that never switched. */
export function agentOfRow(item: AgentJournalRenderItem): string | undefined {
  return 'chatAgent' in item && typeof item.chatAgent === 'string' ? item.chatAgent : undefined
}

/** Names on a notice or a sent message the agent it was written under, not the chat's current one. */
export function withRowAgent(
  item: AgentJournalRenderItem,
  chatAgent: string | undefined
): AgentJournalRenderItem {
  const { body } = item
  const named =
    body.kind === 'status'
      ? !readAgentJournalTurn(body)
      : body.kind === 'message' && body.role === 'user'
  if (chatAgent === undefined || !named) {
    return item
  }
  const cached = stamped.get(item)
  if (cached?.chatAgent === chatAgent) {
    return cached
  }
  const next = { ...item, chatAgent }
  stamped.set(item, next)
  return next
}
