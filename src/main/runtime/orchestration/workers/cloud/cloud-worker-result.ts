import type { CloudResultOutcome } from '#shared/agent-launch/cloud/cloud-run-contract'
import { readCloudResultLine } from '#shared/agent-launch/cloud/cloud-result-lines'
import type { AgentJournalItemBody } from '#shared/agent-session/journal/agent-session-journal-types'

export type CloudWorkerResult = { outcome: CloudResultOutcome; report: string }

/** What the cloud said since the last message it was sent: a turn a restart cut counts with the one
 *  that read on, whose own message was never sent. */
export function cloudWordsSinceLastMessage(): {
  add(body: AgentJournalItemBody): void
  words: string[]
} {
  const words: string[] = []
  return {
    words,
    add(body) {
      if (body.kind !== 'message') {
        return
      }
      if (body.role === 'user' && body.origin !== 'restart-continuation') {
        words.length = 0
      } else if (body.role === 'assistant') {
        words.push(body.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n'))
      }
    }
  }
}

/** The last `RESULT:` line, with the whole message it is in. No line is no result: cloud text is not
 *  guessed at. */
export function readCloudWorkerResult(words: readonly string[]): CloudWorkerResult | null {
  for (const text of words.toReversed()) {
    const result = readCloudResultLine(text)
    if (result) {
      return { outcome: result.outcome, report: result.rest }
    }
  }
  return null
}
