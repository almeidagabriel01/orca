import { ownWorkspaceKeys } from '@/lib/workspace/ownership/own-workspace-entries'
import { toast } from 'sonner'
import { useAppStore } from '@/store/index'
import { translate } from '@/i18n/i18n'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { AGENT_CHAT_ACCOUNT_OPTION_ID } from '../../../../../shared/agent-launch/accounts/agent-chat-account-choice'
import { isTuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent-config'
import { launchAgentInNewTabWithOutcome } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab'
import { structuredChatTabBySessionId } from '@/lib/agent-session/tab-identity/structured-chat-tab-index'
import { captureNativeChatComposerFocusIntent } from '@/components/native-chat/composer/focus/native-chat-composer-focus-intent'
import { readNativeChatComposerDraft } from '@/components/native-chat/drafts/native-chat-composer-draft-store'
import { structuredAgentSessionDraftScopeKey } from '@/components/native-chat/drafts/native-chat-draft-scope'
import { nativeChatComposerHasUserContent } from '@/components/native-chat/attachments/chips/native-chat-pending-attachment-cache'

/** A chat that hasn't started has nothing to continue, so "Continue with" another agent opens a
 *  fresh chat there, in the same group, with the typed text, and closes the empty one.
 *  Claude's account rides along as the create option; false when the launch was refused. */
export function replaceUnstartedChatAgent(args: {
  sessionId: string
  agent: string
  /** Claude only: a saved account id, `system` or `host`. */
  accountChoice?: string
}): boolean {
  const state = useAppStore.getState()
  const found = ownWorkspaceKeys(state.unifiedTabsByWorktree).flatMap((worktreeId) => {
    const tab = structuredChatTabBySessionId(
      state.unifiedTabsByWorktree,
      worktreeId,
      args.sessionId
    )
    return tab ? [{ worktreeId, tab }] : []
  })[0]
  const scope = structuredAgentSessionDraftScopeKey(args.sessionId)
  const text = readNativeChatComposerDraft(scope).text
  if (!isTuiAgent(args.agent)) {
    return false
  }
  if (!found || (nativeChatComposerHasUserContent(scope) && text.trim() === '')) {
    toast.error(
      translate(
        'components.native-chat.agentSwitch.removeAttachments',
        'Remove the attachments to pick another agent.'
      )
    )
    return false
  }
  const result = launchAgentInNewTabWithOutcome({
    requestId: createNonSecureContextUuid(),
    focusIntent: captureNativeChatComposerFocusIntent(),
    requestedSurface: 'chat',
    agent: args.agent,
    worktreeId: found.worktreeId,
    groupId: found.tab.groupId,
    ...(args.agent === 'claude' && args.accountChoice
      ? {
          chatSessionOptions: {
            [AGENT_CHAT_ACCOUNT_OPTION_ID]: args.accountChoice
          }
        }
      : {}),
    ...(text.trim() ? { prompt: text, promptDelivery: 'draft' as const } : {})
  })
  if (!result || 'refused' in result) {
    return false
  }
  state.closeUnifiedTab(found.tab.id, { recordInteraction: false })
  return true
}
