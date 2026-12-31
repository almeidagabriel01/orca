import type { AgentPickerChoice, CustomChatTab } from '@/components/agent/agent-picker-search-rows'
import { nativeChatModelDuplicateNameDetails } from '#shared/native-chat/input/session-options/native-chat-model-duplicate-names'

type CustomChatModels = CustomChatTab['customChat']['models']

/** What tells models of the same name apart. */
export const customChatModelDetails = (models: CustomChatModels): ReadonlyMap<string, string> =>
  nativeChatModelDuplicateNameDetails(
    models.map(({ id, label }) => ({ value: id, label })),
    (choice) => choice.label
  )

/** The custom chat agents' models a search finds. */
export function searchCustomChatModels(chats: readonly AgentPickerChoice[], query: string) {
  const words = query.toLowerCase().trim().split(/\s+/)
  return chats
    .filter((chat): chat is CustomChatTab => chat.customChat !== undefined)
    .flatMap((chat) => {
      const models = chat.customChat.modelDisabled ? [] : chat.customChat.models
      const details = customChatModelDetails(models)
      return models
        .filter((model) => {
          const text =
            `${model.label} ${chat.label} ${chat.customChat.agent} ${model.id}`.toLowerCase()
          return words.every((word) => text.includes(word))
        })
        .map((model) => ({ chat, model, detail: details.get(model.id) }))
    })
}
