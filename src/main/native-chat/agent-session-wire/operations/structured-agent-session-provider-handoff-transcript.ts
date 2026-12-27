import type { AgentSessionJournal } from '../../agent-session-journal/store/journal-store'
import { writeContinuationContext } from '../recovery/structured-agent-session-continuation-context'

/** The whole saved chat as a private file, for details the budgeted excerpt omits. */
export async function providerHandoffTranscriptLines(
  journal: Pick<AgentSessionJournal, 'reads' | 'stateDirectory'>,
  boundary: { beforeFence: number; excludeSubmission: string },
  chat: { sessionId: string; wslDistro: string | null } | null
): Promise<string[]> {
  if (!chat) {
    return []
  }
  try {
    const context = await journal.reads.continuationContext({ ...boundary, excludeStatus: true })
    const saved = await writeContinuationContext({ ...chat, context, journal })
    return saved.status === 'current' && saved.transcriptPath
      ? [
          `${saved.truncated ? 'A recent part of the saved chat record' : 'The saved chat record'} is at this path. Read it to recover details omitted above; do not modify or delete it:\n${saved.transcriptPath}`
        ]
      : []
  } catch (error) {
    // The excerpt still carries the chat, so a failed file never holds the message back.
    console.warn('[agent-session] saving the switch transcript failed:', error)
    return []
  }
}
