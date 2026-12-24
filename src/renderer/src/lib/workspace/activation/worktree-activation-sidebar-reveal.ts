import type { useAppStore } from '@/store/index'
import type { WorktreeActivationOptions } from './worktree-activation-surface-selection'

/** Reveals an activated worktree's sidebar row, passing only the reveal options the caller set. */
export function revealActivatedWorktreeInSidebar(
  state: ReturnType<typeof useAppStore.getState>,
  worktreeId: string,
  opts?: WorktreeActivationOptions
): void {
  if (opts?.sidebarRevealBehavior || opts?.executionHostId) {
    state.revealWorktreeInSidebar(worktreeId, {
      ...(opts.sidebarRevealBehavior ? { behavior: opts.sidebarRevealBehavior } : {}),
      ...(opts.executionHostId ? { executionHostId: opts.executionHostId } : {}),
      ...(opts.keepFolds ? { keepFolds: true } : {})
    })
  } else {
    state.revealWorktreeInSidebar(worktreeId)
  }
}
