import type { PersistedState } from '../../../shared/orca-profiles/persisted-state-types'
import type { Repo } from '../../../shared/repository/repo-types'
import {
  type ExecutionHostId,
  getRepoExecutionHostId
} from '../../../shared/execution-host/execution-host'
import { isFolderRepo } from '../../../shared/repository/repo-kind'
import { findExtraFolderWorkspaceIds } from '../../workspaces/catalog/folder-workspace-meta-presence'

/** Use the stored row's host stamp; distinguish host mismatch from missing rows so enrichment cannot silently disappear (#22421). */
export function findRepoRowForHostScopedWrite(
  repos: readonly Repo[],
  id: string,
  hostId: ExecutionHostId
): Repo | undefined {
  const matched = repos.find(
    (candidate) => candidate.id === id && getRepoExecutionHostId(candidate) === hostId
  )
  if (matched) {
    return matched
  }
  const storedHostIds = repos
    .filter((candidate) => candidate.id === id)
    .map((candidate) => getRepoExecutionHostId(candidate))
  if (storedHostIds.length > 0) {
    console.error(
      `[persistence] Discarded a repo update for ${id}: requested host ${hostId}, but the row is stored on ${storedHostIds.join(', ')}. Address updateRepo by the row's own executionHostId stamp.`
    )
  }
  return undefined
}

/** Switching to git-only listing must not hide folder workspaces and trigger saved-tab purging. */
export function assertKindChangeKeepsFolderWorkspaces(
  repo: Repo,
  nextKind: Repo['kind'] | undefined,
  worktreeMeta: PersistedState['worktreeMeta']
): void {
  if (nextKind !== 'git' || !isFolderRepo(repo)) {
    return
  }
  const count = findExtraFolderWorkspaceIds(repo, worktreeMeta).length
  if (count > 0) {
    throw new Error(
      `This folder project has ${count} other workspace${count === 1 ? '' : 's'} that a Git project can't show, so its type was not changed. Delete ${count === 1 ? 'that workspace' : 'those workspaces'} first, or keep it as a folder project.`
    )
  }
}
