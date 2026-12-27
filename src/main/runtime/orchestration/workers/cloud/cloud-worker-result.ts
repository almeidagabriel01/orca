import {
  CLOUD_OPTIONS_LABEL,
  CLOUD_RESULT_LABEL,
  CLOUD_RESULT_OUTCOMES,
  type CloudResultOutcome
} from '#shared/agent-launch/cloud/cloud-run-contract'
import type { AgentJournalItemBody } from '#shared/agent-session/journal/agent-session-journal-types'
import { BOT_ITEM_ASK_LIMITS } from '#shared/bots/items/bot-item-ask'
import { toSafeDisplayLine } from '#shared/text/display-text-safety'

export type CloudWorkerResult = { outcome: CloudResultOutcome; report: string }

const RESULT_LINE = new RegExp(
  `^[\\s*_\`#>]*${CLOUD_RESULT_LABEL}\\s*(${CLOUD_RESULT_OUTCOMES.join('|')})[\\s*_\`.]*$`,
  'i'
)
const OPTIONS_LINE = new RegExp(`^[\\s*_\`#>]*${CLOUD_OPTIONS_LABEL}(.*)$`, 'i')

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

/** No shell a bot uses may end a quoted word on these, or read them as an operator. */
const inertInShells = (text: string): string =>
  text
    .replace(/['‘’‚‛]/g, 'ʼ')
    .replace(/"/g, '”')
    .replace(/[\s&<>^]+/g, ' ')

/** The last `RESULT:` line, with the whole message it is in. No line is no result: cloud text is not
 *  guessed at. */
export function readCloudWorkerResult(words: readonly string[]): CloudWorkerResult | null {
  for (const text of words.toReversed()) {
    const lines = text.split('\n')
    const at = lines.findLastIndex((line) => RESULT_LINE.test(line))
    const named = RESULT_LINE.exec(lines[at] ?? '')?.[1]?.toLowerCase()
    const outcome = CLOUD_RESULT_OUTCOMES.find((known) => known === named)
    if (outcome) {
      return { outcome, report: lines.toSpliced(at, 1).join('\n').trim() }
    }
  }
  return null
}

/** The answers on the last `OPTIONS:` line, each one safe to show on a line and to give an item. */
export function readCloudOptions(text: string): string[] {
  const line = text.split('\n').findLast((candidate) => OPTIONS_LINE.test(candidate))
  const listed = (OPTIONS_LINE.exec(line ?? '')?.[1] ?? '')
    .split('|')
    .map((option) =>
      inertInShells(toSafeDisplayLine(option))
        .replace(/^[*_`\s]+|[*_`\s]+$/g, '')
        .slice(0, BOT_ITEM_ASK_LIMITS.label)
        .trim()
    )
    .filter(Boolean)
  return [...new Set(listed)].slice(0, BOT_ITEM_ASK_LIMITS.options)
}
