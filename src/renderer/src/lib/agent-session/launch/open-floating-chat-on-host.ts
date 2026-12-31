import { useAppStore } from '@/store/index'
import { structuredAgentSessionDraftScopeKey } from '@/store/native-chat/drafts/native-chat-draft-scope'
import { readNativeChatComposerDraft } from '@/store/native-chat/drafts/native-chat-composer-draft-store'
import { floatingTabHostId } from '@/store/workspaces/floating/floating-tab-host'
import {
  admitFloatingWorkspaceHost,
  chooseFloatingWorkspaceHost
} from '@/store/workspaces/floating/floating-workspace-host'
import { structuredChatTabById } from '@/lib/agent-session/tab-identity/structured-chat-tab-index'
import { createNonSecureContextUuid } from '#shared/identifiers/non-secure-context-uuid'
import { isTuiAgent } from '#shared/agent-launch/catalog/tui-agent-config'
import type { ExecutionHostId } from '#shared/execution-host/execution-host'
import { FLOATING_TERMINAL_WORKTREE_ID } from '#shared/workspace/identity/floating-workspace-id'
import { launchAgentInNewTabWithOutcome } from './new-tab/launch-agent-in-new-tab'
import { moveChatDraft } from './structured-chat-moved-project'

export type FloatingChatSource = {
  tabId: string
  groupId: string
  sessionId: string
  agent: string
  /** Nothing was said in it yet, so the new chat takes its place. */
  empty: boolean
  /** `empty` read now: a message can be sent while the new chat starts. */
  isEmpty: () => boolean
}

function draftHoldsServerFiles({ tabId, sessionId }: FloatingChatSource): boolean {
  if (!floatingTabHostId(useAppStore.getState(), FLOATING_TERMINAL_WORKTREE_ID, tabId)) {
    return false
  }
  const { images, pastedTextFiles } = readNativeChatComposerDraft(
    structuredAgentSessionDraftScopeKey(sessionId)
  )
  return images.length > 0 || Object.keys(pastedTextFiles ?? {}).length > 0
}

const opening = new Set<string>()

/** A chat can't change computers, so the pick opens one there. The old chat stays until it has started. */
export async function openFloatingChatOnHost(
  source: FloatingChatSource,
  hostId: ExecutionHostId
): Promise<void> {
  const { agent, sessionId } = source
  if (opening.has(sessionId) || !isTuiAgent(agent)) {
    return
  }
  if (!admitFloatingWorkspaceHost(useAppStore.getState(), hostId)) {
    return
  }
  opening.add(sessionId)
  try {
    chooseFloatingWorkspaceHost(hostId)
    const launch = launchAgentInNewTabWithOutcome({
      agent,
      worktreeId: FLOATING_TERMINAL_WORKTREE_ID,
      groupId: source.groupId,
      workspaceExecutionHostId: hostId,
      requestedSurface: 'chat',
      selectedExecutionHostId: hostId,
      requestId: createNonSecureContextUuid()
    })
    const settled =
      launch && 'structuredSettlement' in launch ? await launch.structuredSettlement : null
    if (settled?.kind !== 'structured') {
      return
    }
    // Files attached on a server are only on it, so that draft stays in the old chat.
    if (draftHoldsServerFiles(source)) {
      return
    }
    const moved = await moveChatDraft(
      {
        sessionId: settled.sessionId,
        worktreeId: FLOATING_TERMINAL_WORKTREE_ID,
        executionHostId: hostId
      },
      sessionId
    )
    const { unifiedTabsByWorktree, closeUnifiedTab } = useAppStore.getState()
    const oldTab = structuredChatTabById(
      unifiedTabsByWorktree,
      FLOATING_TERMINAL_WORKTREE_ID,
      source.tabId
    )
    if (moved && source.isEmpty() && oldTab) {
      closeUnifiedTab(oldTab.id)
    }
  } finally {
    opening.delete(sessionId)
  }
}
