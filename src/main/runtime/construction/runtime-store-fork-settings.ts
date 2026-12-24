import type { NativeChatPromptSuggestionSettingsSlice } from '../../../shared/native-chat/settings/native-chat-appearance-settings'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'

/** Settings the fork reads through the runtime store, with the prompt suggestion slice. */
export type RuntimeStoreForkSettings = NativeChatPromptSuggestionSettingsSlice &
  Partial<
    Pick<
      GlobalSettings,
      | 'accountNames'
      | 'accountSyncMeta'
      | 'computerAwakeMode'
      | 'keepComputerAwakeWhileAgentsRun'
      | 'jobScheduler'
      | 'emptyWorkspaceSurface'
      | 'managedAccountDisplayNames'
    >
  >
