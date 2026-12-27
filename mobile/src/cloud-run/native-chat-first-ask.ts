import type { NativeChatMessage } from '../../../src/shared/native-chat/native-chat-types'

/** What the person first asked for: the task a new cloud session starts on. */
export function nativeChatFirstAsk(messages: readonly NativeChatMessage[]): string {
  const first = messages.find((message) => message.role === 'user')
  return (first?.blocks ?? [])
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('\n')
}
