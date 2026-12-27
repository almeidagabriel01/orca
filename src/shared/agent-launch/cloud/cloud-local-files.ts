import { nativeChatAttachmentSpans } from '../../native-chat/attachments/native-chat-text-attachment-references'
import { isCloudChatAgent } from './cloud-chat-agent'

/** Whether a message to `agent` would name files of this computer, which its cloud can't open. */
export function cloudMissesFiles(agent: string, text: string, hasAttachments: boolean): boolean {
  return isCloudChatAgent(agent) && (hasAttachments || nativeChatAttachmentSpans(text).length > 0)
}
