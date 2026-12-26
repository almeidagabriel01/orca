import type Database from '../../../sqlite/sync-database'
import type { JournalDomainQueueRow } from '../journal-domain-queue-rows'
import { readJournalDomainLiveQueueRows } from './journal-domain-queue-reads'
import type { QueuedMessageRow } from './queued-message-table'

export type Change = {
  prior: JournalDomainQueueRow | null
  card: QueuedMessageRow
  /** Hold reasons and accounts are neither content nor state, so they keep edit holds. */
  holdOnly?: boolean
}

/** The person moved the chat to another account: this agent's unsent cards follow it. */
export function queuedAccountChanges(
  db: Database.Database,
  target: { sessionId: string; epoch: string },
  { agent, accountChoice }: { agent: string; accountChoice: string }
): Change[] {
  return readJournalDomainLiveQueueRows(db, target).flatMap((prior) => {
    const pick = prior.card.targetSelection
    return pick?.agent === agent && pick.accountChoice !== accountChoice
      ? [
          {
            prior,
            card: { ...prior.card, targetSelection: { ...pick, accountChoice } },
            holdOnly: true
          }
        ]
      : []
  })
}
