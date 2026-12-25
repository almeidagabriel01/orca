import type { AgentSessionConversationView } from '../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { agentSessionHandedOff } from '../../../shared/agent-session/lifecycle/records/agent-session-continued-to'
import { structuredAgentRuntimeMetadata } from '../../runtime/agent-session/installation/structured-agent-runtime-metadata'
import type { AgentSessionConversationKeys } from '../../runtime/agent-session/records/agent-session-conversation-key-index'
import {
  activeOwnershipKeys,
  listStructuredProviderSessionOwnership,
  ownershipKey,
  retiredChatConversations,
  type StructuredProviderSessionOwnership
} from '../agent-session-wire/host/structured-provider-session-ownership'
import { conversationFamily } from './structured-conversation-key'

/** Every conversation a chat holds: its chain's, then those of agents it switched away from. */
export function listChatProviderSessionOwnership(
  records: readonly AgentSessionConversationView[]
): StructuredProviderSessionOwnership[] {
  return [
    ...listStructuredProviderSessionOwnership(records),
    // Like its chain's, they leave with a chat handed off to another host.
    ...records
      .filter((record) => !agentSessionHandedOff(record))
      .flatMap((record) =>
        (record.retiredConversations ?? []).flatMap(
          ({ provider, accountHome, providerSessionIds }) =>
            structuredAgentRuntimeMetadata(provider)?.sessionHistory
              ? providerSessionIds.map((providerSessionId) => ({
                  executionHostId: record.location.executionHostId,
                  sessionId: record.sessionId,
                  wslDistro: record.location.wslDistro,
                  workspaceId: record.location.workspaceId,
                  ...(record.launchDirectory ? { launchDirectory: record.launchDirectory } : {}),
                  provider,
                  chatAgent: record.provider,
                  providerSessionId,
                  conversationName: record.conversationName,
                  leaseNeverAcquired: record.leaseNeverAcquired,
                  ownerObservation: record.ownerObservation,
                  role: 'earlier' as const,
                  key: {
                    family: conversationFamily(provider),
                    id: providerSessionId,
                    home: accountHome
                  }
                }))
              : []
        )
      )
  ]
}

/** Terminal resume command checks cover retired conversations too, in any case. */
export const resumeCommandKeys: AgentSessionConversationKeys = (chat) => [
  ...activeOwnershipKeys(chat),
  ...retiredChatConversations(chat).map((held) => ownershipKey(held).toLowerCase())
]
