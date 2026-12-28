import type { CloudStartSource } from './cloud-chat-start-source'
import type {
  AgentSessionCloudStatus,
  CloudResultOutcome
} from '#shared/agent-launch/cloud/cloud-run-contract'

/** What the last read of the session said, for the chat's status. */
export type CloudReadFacts = Pick<
  AgentSessionCloudStatus,
  'readState' | 'quietSince' | 'readAt' | 'sessionMissing' | 'accountProblem'
>

/** How the session stood at `readTo`, so a later read of it starts from there. */
export type CloudSessionSeen = {
  over: 'ended' | 'stopped' | null
  result: CloudResultOutcome | null
  /** Tasks that may still wake it. */
  background?: number
}

/** One message sent to a vendor's cloud, and how its CLI reports back. */
export type CloudChatTurnInput = {
  /** The cloud conversation to continue; null starts one. */
  threadId: string | null
  /** How far that conversation was already shown, for a vendor that is asked for news. */
  readTo: string | null
  /** The cloud may still work on an earlier message, whose turn was not seen to its end. */
  unsettled: boolean
  text: string
  seen?: CloudSessionSeen
  /** The cloud conversation exists from here on, even if this turn fails later. */
  onThread(threadId: string, run?: CloudStartSource): void
  /** The vendor confirmed the message: what was seen before it is no longer this message's. */
  onSent(): void
  onRead(readTo: string, seen?: CloudSessionSeen): void
  /** Replaces what the chat's status says about the reading. */
  onStatus(facts: CloudReadFacts): void
  /** The vendor's turn ended with no report, so this one only waits: a new message may end it. */
  onIdle(idle: boolean): void
  onMessage(message: { id: string; text: string }): void
  onTool(tool: CloudChatTool & { id: string }): void
}

/** Something the agent did in the cloud, already done when it is shown. */
export type CloudChatTool = {
  title: string
  kind: 'read' | 'edit' | 'search' | 'execute' | 'fetch' | 'other'
  input: Record<string, unknown>
}

/** `unread`: the message arrived, but the agent has not got to it yet. `question`: the agent waits for
 *  an answer that only the vendor's own page takes. */
export type CloudChatTurnEnd = 'completed' | 'stopped' | 'unread' | 'question'

export type CloudChatTurn = {
  /** Rejects with a `CloudChatTurnError` when the turn failed or its outcome is unknown. */
  ended: Promise<CloudChatTurnEnd>
  /** Asks the vendor to stop the cloud turn; `ended` settles once its CLI answered. */
  stop(): void
}

export type StartCloudChatTurn = (input: CloudChatTurnInput) => CloudChatTurn

export type CloudChatTurnErrorKind =
  | 'failed'
  | 'busy'
  | 'signed-out'
  | 'usage-limit'
  /** Orca can't read the session, which may still run. */
  | 'unreadable'

/** How the vendors' CLIs word a spent plan; spaces may be missing from text drawn in a terminal. */
export function saysUsageLimit(text: string): boolean {
  return /usage\s*limit|(?:hit|reached)\s*your[\w\s-]{0,30}limit/i.test(text)
}

export class CloudChatTurnError extends Error {
  constructor(
    readonly kind: CloudChatTurnErrorKind,
    message: string,
    /** The contract's code for a problem that has one. */
    readonly code?: string
  ) {
    super(message)
    this.name = 'CloudChatTurnError'
  }
}
