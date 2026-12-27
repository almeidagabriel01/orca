// The lines a cloud session ends its message with, for Orca: read by bots, drawn as buttons for people.

import { BOT_ITEM_ASK_LIMITS } from '../../bots/items/bot-item-ask'
import { toSafeDisplayLine } from '../../text/display-text-safety'
import {
  CLOUD_OPTIONS_LABEL,
  CLOUD_RESULT_LABEL,
  CLOUD_RESULT_OUTCOMES,
  type CloudResultOutcome
} from './cloud-run-contract'

const RESULT_LINE = new RegExp(
  `^[\\s*_\`#>]*${CLOUD_RESULT_LABEL}\\s*(${CLOUD_RESULT_OUTCOMES.join('|')})[\\s*_\`.]*$`,
  'i'
)
const OPTIONS_LINE = new RegExp(`^[\\s*_\`#>]*${CLOUD_OPTIONS_LABEL}(.*)$`, 'i')

/** The last `RESULT:` line, with the message without it; null when no line names an outcome. */
export function readCloudResultLine(
  text: string
): { outcome: CloudResultOutcome; rest: string } | null {
  const lines = text.split('\n')
  const at = lines.findLastIndex((line) => RESULT_LINE.test(line))
  const named = RESULT_LINE.exec(lines[at] ?? '')?.[1]?.toLowerCase()
  const outcome = CLOUD_RESULT_OUTCOMES.find((known) => known === named)
  return outcome ? { outcome, rest: lines.toSpliced(at, 1).join('\n').trim() } : null
}

/** No shell a bot uses may end a quoted word on these, or read them as an operator. */
const inertInShells = (text: string): string =>
  text
    .replace(/['‘’‚‛]/g, 'ʼ')
    .replace(/"/g, '”')
    .replace(/[\s&<>^]+/g, ' ')

/** The answers on the last `OPTIONS:` line, each one safe to show on a line. */
function listedOptions(text: string, clean: (option: string) => string): string[] {
  const line = text.split('\n').findLast((candidate) => OPTIONS_LINE.test(candidate))
  const listed = (OPTIONS_LINE.exec(line ?? '')?.[1] ?? '')
    .split('|')
    .map((option) =>
      clean(toSafeDisplayLine(option))
        .replace(/^[*_`\s]+|[*_`\s]+$/g, '')
        .slice(0, BOT_ITEM_ASK_LIMITS.label)
        .trim()
    )
    .filter(Boolean)
  return [...new Set(listed)].slice(0, BOT_ITEM_ASK_LIMITS.options)
}

/** The same answers, each one safe to give an item from a shell too. */
export const readCloudOptions = (text: string): string[] => listedOptions(text, inertInShells)

/** A row a cloud session wrote, which stays one after its chat moves back to a computer. */
export const isCloudSessionRow = (item: { itemId: string }): boolean =>
  item.itemId.startsWith('legacy:claude-cloud:')

/** A message as a person reads it: the lines Orca acted on are gone, and any other text stays. */
export function cloudWordsForPeople(text: string): { text: string; options: string[] } {
  const result = readCloudResultLine(text)
  if (!result) {
    return { text, options: [] }
  }
  const options =
    result.outcome === 'question' ? listedOptions(result.rest, (option) => option) : []
  if (options.length === 0) {
    return { text: result.rest, options }
  }
  const lines = result.rest.split('\n')
  const at = lines.findLastIndex((line) => OPTIONS_LINE.test(line))
  // A question with no words of its own still shows what it offers.
  return { text: lines.toSpliced(at, 1).join('\n').trim() || options.join(' | '), options }
}
