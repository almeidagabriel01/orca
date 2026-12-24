import type { StructuredAgentLaunchSettlement } from '@/lib/agent-session/launch/continuation/structured-agent-launch-settlement'
import type { NativeChatComposerFocusIntent } from '@/components/native-chat/composer/focus/native-chat-composer-focus-intent'

/** A chat the resumed one takes the place of: it opens right after that tab. */
export type AiVaultChatReplacement = {
  afterTabId: string
  /** Told the new tab's id once it opens. */
  focusIntent: NativeChatComposerFocusIntent
  /** Returns false once the user navigated away so delayed preparation never steals focus. */
  current?: () => boolean
  /** Called once; null means no launch began. Return true to suppress the already-handled failure toast. */
  onSettled: (settlement: StructuredAgentLaunchSettlement | null) => boolean
}
