import { toast } from 'sonner'
import { useAppStore } from '@/store/index'
import { openMobileEmulatorTab } from '@/lib/simulator/launch/open-mobile-emulator-tab'
import { errorMessage } from '#shared/errors/error-message'
import type { EmptyWorkspaceSurface } from '#shared/agent-launch/choices/empty-workspace-surface'

/** Opens the + menu item Settings chose for an empty workspace; false leaves the shell to the caller. */
export function openEmptyWorkspaceMenuSurface(
  worktreeId: string,
  surface: EmptyWorkspaceSurface | undefined,
  seedShell: () => void
): boolean {
  if (surface !== 'new-browser' && surface !== 'new-markdown' && surface !== 'new-simulator') {
    return false
  }
  const state = useAppStore.getState()
  const groupId = state.ensureWorktreeRootGroup(worktreeId)
  const opened =
    surface === 'new-browser'
      ? state.openNewBrowserTabInActiveWorkspace(groupId)
      : surface === 'new-markdown'
        ? state.openNewMarkdownInActiveWorkspace(groupId)
        : openMobileEmulatorTab(worktreeId, { targetGroupId: groupId })
  // Why: a surface this host can't open still leaves the workspace usable.
  void opened.catch((error: unknown) => {
    toast.error(errorMessage(error))
    seedShell()
  })
  return true
}
