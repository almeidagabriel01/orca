import {
  parseExecutionHostId,
  toRuntimeExecutionHostId,
  toSshExecutionHostId,
  type ExecutionHostId
} from '../../execution-host/execution-host'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../workspace/identity/floating-workspace-id'
import type { TabContentType } from '../tab-groups/tab-types'
import type { PersistedOpenFile } from '../../workspace-session/workspace-session-state-types'
import { editorTabFile } from './workspace-layout-editor-tab-file'

type FileOwner = Pick<
  PersistedOpenFile,
  'filePath' | 'externalSshTargetId' | 'runtimeEnvironmentId'
>

/** The host a tab's file is on; undefined when the file belongs to another workspace, whose owner decides it. */
export function shownFileExecutionHostId(
  file: Omit<FileOwner, 'filePath'> & { worktreeId?: string },
  worktreeId: string,
  hostId: ExecutionHostId
): ExecutionHostId | undefined {
  if (file.externalSshTargetId) {
    return toSshExecutionHostId(file.externalSshTargetId)
  }
  if (file.runtimeEnvironmentId) {
    return toRuntimeExecutionHostId(file.runtimeEnvironmentId)
  }
  return (file.worktreeId ?? worktreeId) === worktreeId ? hostId : undefined
}

/** A terminal or chat tab's own host: no host places the floating workspace, so only its tabs may name a paired server. */
export function terminalTabOwnHostId(
  worktreeId: string,
  hostId: ExecutionHostId | undefined
): ExecutionHostId | undefined {
  return worktreeId === FLOATING_TERMINAL_WORKTREE_ID &&
    parseExecutionHostId(hostId)?.kind === 'runtime'
    ? hostId
    : undefined
}

/** Loading drops a host a workspace's tabs cannot name, so a tab created with one would change host on restart. */
export const namesUnkeptTabHost = (worktreeId: string, hostId: ExecutionHostId | undefined) =>
  Boolean(hostId) && !terminalTabOwnHostId(worktreeId, hostId)

/** Editor tabs follow file ownership, a terminal or chat tab its own host when it names one; all others follow their partition. */
export function tabExecutionHostId(
  tab: {
    kind: TabContentType
    entityId: string
    terminal?: { executionHostId?: ExecutionHostId }
    agentSessionHostId?: ExecutionHostId
  },
  workspace: {
    worktreeId: string
    tabs: readonly { entityId: string }[]
    editorFiles?: readonly FileOwner[]
  },
  hostId: ExecutionHostId
): ExecutionHostId {
  const file = tab.kind === 'editor' ? editorTabFile(workspace, tab.entityId) : undefined
  return (
    (file && shownFileExecutionHostId(file, workspace.worktreeId, hostId)) ??
    tab.terminal?.executionHostId ??
    tab.agentSessionHostId ??
    hostId
  )
}
