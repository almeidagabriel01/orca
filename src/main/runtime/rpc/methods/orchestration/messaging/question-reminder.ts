/** A question its holder left unanswered wakes that holder once more before its asker hears of it. */

import type { OrcaRuntimeService } from '../../../../orca-runtime'
import { localOrchestrationCliCommand } from '../../../../orchestration/workers/launch/orchestration-cli-command'

export function questionReminderId(questionId: string): string {
  return `msg_reminder_${questionId}`
}

/** False when this question was already reminded: the reminder's own id is the durable record. */
export function remindQuestionHolder(
  runtime: Pick<
    OrcaRuntimeService,
    'getOrchestrationDb' | 'notifyMessageArrived' | 'getTerminalOrchestrationCliTarget'
  >,
  /** The taker key of the holder, who runs the commands: theirs is the CLI to name. */
  holder: string,
  questionId: string,
  /** The asking worker's Dispatch, when the holder can tell it to keep waiting. */
  askerDispatchId?: string
): boolean {
  const db = runtime.getOrchestrationDb()
  const id = questionReminderId(questionId)
  const asked = db.inbox.getMessageById(questionId)
  if (!asked || db.inbox.getMessageById(id)) {
    return false
  }
  const cli = holder.startsWith('terminal:')
    ? runtime.getTerminalOrchestrationCliTarget(holder.slice('terminal:'.length)).cliCommand
    : localOrchestrationCliCommand()
  const note = askerDispatchId
    ? ` and keep the asker waiting with: ${cli} orchestration send --to dispatch:${askerDispatchId} --thread-id ${questionId} --subject 'Asking the user' --body 'Wait for the answer.'`
    : ''
  const reminder = db.messages.insertMessage({
    id,
    from: asked.from_handle,
    to: asked.to_handle,
    subject: 'Unanswered question',
    body: `Question ${questionId} is still unanswered and its asker is waiting for you. Answer with: ${cli} orchestration reply --id ${questionId} --body '<answer>'. If the decision is your owner's, ask them now in this chat${note}`,
    threadId: questionId,
    runId: asked.run_id
  })
  // After the decision's write commits.
  queueMicrotask(() => runtime.notifyMessageArrived(reminder.to_handle, reminder.type))
  return true
}
