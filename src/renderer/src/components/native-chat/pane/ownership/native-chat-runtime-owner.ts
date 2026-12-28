import { runtimeEnvironmentIdOrLocalUnlessTwin } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { createNativeChatTabOwnerSelector } from '@/lib/agent-session/tab-identity/native-chat-tab-owner'
import type { WorktreeRuntimeOwnerState } from '@/lib/workspace/ownership/worktree-runtime-owner-state'
import {
  floatingTabEnvironmentId,
  type FloatingTabHostState
} from '@/store/workspaces/floating/floating-tab-host'
import type { AppState } from '@/store/types'

export type NativeChatRuntimeOwnerState = Pick<AppState, 'tabsByWorktree'> &
  FloatingTabHostState &
  WorktreeRuntimeOwnerState

export function createNativeChatRuntimeSelector(terminalTabId: string) {
  const selectOwner = createNativeChatTabOwnerSelector(terminalTabId)
  return (state: NativeChatRuntimeOwnerState): string | null => {
    const worktreeId = selectOwner({ tabsByWorktree: state.tabsByWorktree })
    return (
      (worktreeId && floatingTabEnvironmentId(state, worktreeId, terminalTabId)) ||
      runtimeEnvironmentIdOrLocalUnlessTwin(state, worktreeId)
    )
  }
}
