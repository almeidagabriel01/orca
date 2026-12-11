import { parseWslUncPath } from '../../file-access/wsl-paths'
import { splitWorktreeIdForFilesystem } from '../../worktree/id'
import { aiVaultWorkspaceScopeRoot } from '../scanning/ai-vault-workspace-scope-root'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  normalizeExecutionHostId,
  type ExecutionHostId
} from '../../execution-host/execution-host'
import {
  createNormalizedPathInsideOrEqualMatcher,
  isRuntimePathAbsolute,
  normalizeRuntimePathForComparison
} from '../../file-access/cross-platform-path'
import type {
  AiVaultSessionOwnerRepo,
  AiVaultSessionOwnerWorkspace,
  AiVaultSessionWorktreeStatus
} from './ai-vault-session-worktree'

export type WorktreeCandidate = {
  worktree: AiVaultSessionOwnerWorkspace
  path: string
  hostId: ExecutionHostId
  status: Exclude<AiVaultSessionWorktreeStatus, 'current'>
  source: 'current-path' | 'prior-path'
  // Precomputed so a 500-session scan doesn't re-normalize ~500 roots per session.
  ownsNormalizedCwd: (normalizedCwd: string) => boolean
  normalizedPathLength: number
  normalizedPath: string
}

export function buildWorktreeCandidates(
  worktrees: readonly AiVaultSessionOwnerWorkspace[],
  repos: readonly AiVaultSessionOwnerRepo[]
): WorktreeCandidate[] {
  const candidates: WorktreeCandidate[] = []
  const repoById = new Map(repos.map((repo) => [repo.id, repo]))
  for (const worktree of worktrees) {
    const repo = repoById.get(worktree.repoId)
    const hostId =
      normalizeExecutionHostId(worktree.hostId) ??
      (repo ? getRepoExecutionHostId(repo) : LOCAL_EXECUTION_HOST_ID)
    const root = aiVaultWorkspaceScopeRoot(worktree)
    if (hasUsablePath(root)) {
      candidates.push(...makeWorktreeCandidates(worktree, root, hostId, 'current-path'))
    }
    for (const priorWorktreeId of worktree.priorWorktreeIds ?? []) {
      const parsed = splitWorktreeIdForFilesystem(priorWorktreeId)
      if (!parsed || parsed.repoId !== worktree.repoId || !hasUsablePath(parsed.worktreePath)) {
        continue
      }
      candidates.push(
        ...makeWorktreeCandidates(worktree, parsed.worktreePath, hostId, 'prior-path')
      )
    }
  }
  return candidates
}

function makeWorktreeCandidates(
  worktree: AiVaultSessionOwnerWorkspace,
  path: string,
  hostId: ExecutionHostId,
  source: WorktreeCandidate['source']
): WorktreeCandidate[] {
  // A WSL UNC root also owns sessions recorded under its Linux-native cwd.
  const wslPath = parseWslUncPath(path)
  const cwdPaths = wslPath ? [path, wslPath.linuxPath] : [path]
  return cwdPaths.map((cwdPath): WorktreeCandidate => ({
    worktree,
    path,
    hostId,
    status: worktree.isArchived ? 'archived' : 'active',
    source,
    ownsNormalizedCwd: createNormalizedPathInsideOrEqualMatcher(cwdPath),
    normalizedPath: normalizeRuntimePathForComparison(cwdPath),
    normalizedPathLength: normalizeRuntimePathForComparison(path).length
  }))
}

function hasUsablePath(pathValue: string): boolean {
  const trimmed = pathValue.trim()
  return Boolean(trimmed && isRuntimePathAbsolute(trimmed))
}

export function compareWorktreeCandidates(
  left: WorktreeCandidate,
  right: WorktreeCandidate
): number {
  const lengthDifference = right.normalizedPathLength - left.normalizedPathLength
  if (lengthDifference !== 0) {
    return lengthDifference
  }
  if (left.source === right.source) {
    return 0
  }
  return left.source === 'current-path' ? -1 : 1
}
