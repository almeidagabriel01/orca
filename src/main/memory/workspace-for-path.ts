import type { HeavyCommandWorkspace } from '#shared/diagnostics/process-stats-types'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '#shared/execution-host/execution-host'
import { getFolderWorkspaceWorktreeHostId } from '#shared/folder-workspaces/folder-workspace-worktree'
import { folderWorkspaceKey } from '#shared/workspace/identity/workspace-scope'
import { getRepoMainWorktreeId, splitWorktreeIdForFilesystem } from '#shared/worktree/id'
import { findResolvedWorktreeIdForPath } from '../runtime/workspaces/catalog/runtime-worktree-path-identity'
import {
  createProjectGroupNameLookup,
  resolveWorktreeMemoryNames,
  type MemorySnapshotStore
} from './memory-snapshot-buckets'

function listLocalWorkspaceRoots(store: MemorySnapshotStore): { id: string; path: string }[] {
  const roots = new Map<string, string>()
  for (const repo of store.getRepos?.() ?? []) {
    if (getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID) {
      roots.set(getRepoMainWorktreeId(repo), repo.path)
    }
  }
  for (const worktreeId of Object.keys(
    store.getAllWorktreeMetaForHost?.(LOCAL_EXECUTION_HOST_ID) ?? {}
  )) {
    const worktreePath = splitWorktreeIdForFilesystem(worktreeId)?.worktreePath
    if (worktreePath) {
      roots.set(worktreeId, worktreePath)
    }
  }
  for (const folder of store.getFolderWorkspaces?.() ?? []) {
    if (getFolderWorkspaceWorktreeHostId(folder) === LOCAL_EXECUTION_HOST_ID) {
      roots.set(folderWorkspaceKey(folder.id), folder.folderPath)
    }
  }
  return [...roots].map(([id, rootPath]) => ({ id, path: rootPath }))
}

/** Maps a local path to the workspace holding it, named the way this host names its resource rows. */
export function createWorkspaceForPath(
  store: MemorySnapshotStore
): (cwd: string) => HeavyCommandWorkspace | null {
  let roots: { id: string; path: string }[] | null = null
  const projectGroupName = createProjectGroupNameLookup(store)
  return (cwd) => {
    roots ??= listLocalWorkspaceRoots(store)
    const worktreeId = findResolvedWorktreeIdForPath(roots, cwd)
    if (!worktreeId) {
      return null
    }
    const { worktreeName, repoName } = resolveWorktreeMemoryNames(
      worktreeId,
      store,
      projectGroupName
    )
    return { worktreeId, worktreeName, repoName }
  }
}
