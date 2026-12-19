import type { AgentSessionPendingModelChange } from '../../lifecycle/provider-switch/agent-session-provider-switch'

/** Replaces the provider options, sets the permission mode or sets the chat's account (null
 *  clears it), one at a time, so no write touches another. */
export type AgentSessionOptionsReplacement = {
  sessionId: string
  fence: number
  now: number
  expectedUpdatedAt?: number
  expectedOptions?: Readonly<Record<string, string>>
} & (
  | {
      options: Readonly<Record<string, string>>
      /** Present only when an update records, merges, or explicitly clears a pending same-agent model change. */
      pendingModelChange?: AgentSessionPendingModelChange | null
    }
  | { permissionMode: string }
  | { accountChoice: string | null }
)
