// The answers a cloud session offers with its question, drawn as buttons while it still waits for one.

import { CLOUD_READ_AGAIN_MESSAGE } from '../../../agent-launch/cloud/cloud-read-actions'
import type { CloudReadState } from '../../../agent-launch/cloud/cloud-run-contract'
import type { NativeChatMessage } from '../../native-chat-types'

/** Orca's own "read it again", or a send that never left, answers nothing. */
const saysNothingToTheSession = (message: NativeChatMessage): boolean =>
  message.unsent === true ||
  message.restartContinuation === true ||
  message.blocks.some(
    (block) => block.type === 'text' && block.text.trim() === CLOUD_READ_AGAIN_MESSAGE
  )

export function openCloudAnswers(
  messages: readonly NativeChatMessage[],
  readState: CloudReadState | undefined
): { messageId: string; answers: readonly string[] } | null {
  if (readState !== 'waiting') {
    return null
  }
  for (const message of messages.toReversed()) {
    if (message.role === 'user' && !saysNothingToTheSession(message)) {
      return null
    }
    if (message.cloudAnswers) {
      return { messageId: message.id, answers: message.cloudAnswers }
    }
  }
  return null
}
