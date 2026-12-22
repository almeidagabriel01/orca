// How a terminal holding a question changes what its notice writer decides.
import type { QuestionNoticeWriter } from './question-reconcile'
import type { QuestionPartyReads } from './question-party-facts'

export type TerminalTaker = {
  ptyId: string
  paneKeys: readonly string[]
  awaitingTurn: Set<string>
}

/** Holds questions waiting for the terminal's next turn, and reports a terminal that closed. */
export function terminalTakerWriter(
  terminal: TerminalTaker | undefined,
  reads: Pick<QuestionPartyReads, 'terminal'>,
  taker: string,
  write: QuestionNoticeWriter
): QuestionNoticeWriter {
  // Only a terminal seen in this process: a restart reissues handles, which proves nothing.
  const gone = terminal !== undefined && reads.terminal(taker.slice('terminal:'.length)) === null
  return (notice) => {
    if (terminal?.awaitingTurn.has(notice.messageId)) {
      return 'held'
    }
    const result = write(gone ? { ...notice, gone } : notice)
    if (result === 'reminded') {
      // Typing the reminder can precede the terminal's working hook.
      terminal?.awaitingTurn.add(notice.messageId)
    }
    return result
  }
}
