import type { AgentJournalCursor } from '../../journal/agent-session-journal-identity'

/** The chat a fork was copied from, saved on the fork's record. */
export type AgentSessionForkedFrom = {
  sessionId: string
  /** The source response whose turn the fork copied through. */
  itemId: string
  /** Where the inherited history ends in this chat's own journal. */
  childBoundary: { kind: 'item'; itemId: string } | { kind: 'start' }
  /** Saved under the source's shown name; absent on forks older builds titled "<source> fork". */
  plainName?: true
  /** A side chat: each turn carries the source's newer messages to its agent. */
  sideChat?: true
  /** The source journal position its newer messages were carried through. */
  parentDelivered?: AgentJournalCursor
  /** The fork runs a fresh agent session that its first message hands the inherited history. */
  portable?: true
  /** The source had live scheduled tasks when copied; they stay with it. */
  sourceKeepsSchedules?: true
}

/** Moves a side chat's carried-through position forward, only within an epoch; a new epoch re-anchors. */
export function withSideChatParentDelivered<R extends { forkedFrom?: AgentSessionForkedFrom }>(
  record: R,
  through: AgentJournalCursor
): R {
  const forkedFrom = record.forkedFrom
  const held = forkedFrom?.parentDelivered
  return forkedFrom?.sideChat &&
    (!held || held.epoch !== through.epoch || held.sequence < through.sequence)
    ? { ...record, forkedFrom: { ...forkedFrom, parentDelivered: through } }
    : record
}
