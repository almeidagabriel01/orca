/** A question its holder left unanswered wakes that holder once more before its asker hears of it. */

import type { OrcaRuntimeService } from '../../../../orca-runtime'

export function questionReminderId(questionId: string): string {
  return `msg_reminder_${questionId}`
}

/** False when this question was already reminded: the reminder's own id is the durable record. */
export function remindQuestionHolder(
  runtime: Pick<OrcaRuntimeService, 'getOrchestrationDb' | 'notifyMessageArrived'>,
  questionId: string,
  /** The asking worker's Dispatch, when the holder can tell it to keep waiting. */
  askerDispatchId?: string
): boolean {
  const db = runtime.getOrchestrationDb()
  const id = questionReminderId(questionId)
  const asked = db.getMessageById(questionId)
  if (!asked || db.getMessageById(id)) {
    return false
  }
  const note = askerDispatchId
    ? ` and keep the asker waiting with: orca orchestration send --to dispatch:${askerDispatchId} --thread-id ${questionId} --subject 'Asking the user' --body 'Wait for the answer.'`
    : ''
  const reminder = db.insertMessage({
    id,
    from: asked.from_handle,
    to: asked.to_handle,
    subject: 'Unanswered question',
    body: `Question ${questionId} is still unanswered and its asker is waiting for you. Answer with: orca orchestration reply --id ${questionId} --body '<answer>'. If the decision is your owner's, ask them now in this chat${note}`,
    threadId: questionId,
    runId: asked.run_id
  })
  // After the decision's write commits.
  queueMicrotask(() => runtime.notifyMessageArrived(reminder.to_handle, reminder.type))
  return true
}
