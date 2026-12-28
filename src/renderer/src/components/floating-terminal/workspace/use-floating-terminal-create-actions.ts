import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { extractIpcErrorMessage } from '@/runtime/errors/ipc-error'
import { useAppStore } from '@/store/index'
import { openNewTerminalTabInWorkspace } from '@/store/terminals/tabs/creation/terminal-active-workspace-creation'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../../../shared/workspace/identity/floating-workspace-id'
import { errorMessage } from '../../../../../shared/errors/error-message'
import { openDocumentInFloatingWorkspace } from './open-document-in-floating-workspace'
import { canOpenHostTerminal } from './floating-workspace-host-terminal'
import { floatingWorkspaceHostExecutionFacts } from '@/store/workspaces/floating/floating-workspace-host'
import { readRuntimeStatuses } from '@/store/slices/runtime-status/views/runtime-status-owner'
import { parseExecutionHostId, type ExecutionHostId } from '#shared/execution-host/execution-host'
import { toRemoteRuntimePtyId } from '#shared/remote-runtime/remote-runtime-pty-id'
import type { RuntimeTerminalSummaryWithoutPreview } from '#shared/terminal/runtime/runtime-terminal-contracts'

const focusedFloatingGroupId = (): string | undefined =>
  useAppStore.getState().activeGroupIdByWorktree[FLOATING_TERMINAL_WORKTREE_ID]

/** Floating creation goes through the shared workspace commands in the focused floating group; an empty
 *  panel has none, so the floating ID stands in for it. */
export const floatingTerminalCreateActions = {
  createFloatingTerminalTab: (): void => {
    void openNewTerminalTabInWorkspace(
      useAppStore.getState,
      FLOATING_TERMINAL_WORKTREE_ID,
      focusedFloatingGroupId()
    )
  },
  /** Opens a tab on a terminal already running in a paired server's floating workspace. */
  openFloatingTerminalRunningOnHost: (
    hostId: ExecutionHostId,
    terminal: Pick<RuntimeTerminalSummaryWithoutPreview, 'handle' | 'tabId' | 'leafId'>,
    groupId?: string
  ): void => {
    const host = parseExecutionHostId(hostId)
    const executionFacts = floatingWorkspaceHostExecutionFacts(readRuntimeStatuses(), hostId)
    if (
      host?.kind !== 'runtime' ||
      !executionFacts ||
      !canOpenHostTerminal(useAppStore.getState(), terminal)
    ) {
      return
    }
    void openNewTerminalTabInWorkspace(
      useAppStore.getState,
      FLOATING_TERMINAL_WORKTREE_ID,
      groupId ?? focusedFloatingGroupId(),
      {
        executionFacts,
        live: {
          initialPtyId: toRemoteRuntimePtyId(terminal.handle, host.environmentId),
          initialLeafId: terminal.leafId,
          id: terminal.tabId
        }
      }
    )
  },
  createFloatingBrowserTab: (): void => {
    void useAppStore
      .getState()
      .openNewBrowserTabInActiveWorkspace(focusedFloatingGroupId() ?? FLOATING_TERMINAL_WORKTREE_ID)
      .catch((error) => {
        toast.error(errorMessage(error))
      })
  },
  createFloatingMarkdownTab: (): void => {
    void useAppStore
      .getState()
      .openNewMarkdownInActiveWorkspace(focusedFloatingGroupId() ?? FLOATING_TERMINAL_WORKTREE_ID)
  },
  openFloatingMarkdownTab: (groupId?: string): void => {
    void (async () => {
      try {
        const document = await window.api.app.pickFloatingMarkdownDocument()
        if (document) {
          openDocumentInFloatingWorkspace(useAppStore.getState().openFile, document, {
            targetGroupId: groupId ?? focusedFloatingGroupId()
          })
        }
      } catch (error) {
        toast.error(
          extractIpcErrorMessage(
            error,
            translate(
              'components.toastFallbacks.markdownOpenFailed',
              'Failed to open markdown file.'
            )
          )
        )
      }
    })()
  }
}
