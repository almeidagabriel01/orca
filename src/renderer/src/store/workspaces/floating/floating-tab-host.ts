import type { ExecutionHostId } from '#shared/execution-host/execution-host'
import { parseExecutionHostId } from '#shared/execution-host/execution-host'
import { terminalTabOwnHostId } from '#shared/workspace-layout/editor-tabs/workspace-layout-tab-host'
import { isFloatingWorkspaceId } from '#shared/workspace/identity/floating-workspace-worktree'

type HostedTab = {
  id: string
  entityId?: string
  executionHostId?: ExecutionHostId
}

export type FloatingTabHostState = {
  unifiedTabsByWorktree?: Readonly<Record<string, readonly HostedTab[] | undefined>>
}

/** The paired server a floating terminal or chat runs on, which only its tab names; undefined is this computer. */
export function floatingTabHostId(
  state: FloatingTabHostState,
  worktreeId: string,
  tabId: string
): ExecutionHostId | undefined {
  if (!isFloatingWorkspaceId(worktreeId)) {
    return undefined
  }
  const tab = state.unifiedTabsByWorktree?.[worktreeId]?.find(
    (candidate) => candidate.id === tabId || candidate.entityId === tabId
  )
  return terminalTabOwnHostId(worktreeId, tab?.executionHostId)
}

export function floatingTabEnvironmentId(
  state: FloatingTabHostState,
  worktreeId: string,
  tabId: string
): string | null {
  const host = parseExecutionHostId(floatingTabHostId(state, worktreeId, tabId))
  return host?.kind === 'runtime' ? host.environmentId : null
}
