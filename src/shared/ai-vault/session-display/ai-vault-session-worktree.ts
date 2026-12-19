// Which live workspace owns a saved session's cwd, on the host that recorded it; shared by desktop and mobile.

import { normalizeExecutionHostId } from '../../execution-host/execution-host'
import { normalizeRuntimePathSeparators } from '../../file-access/cross-platform-path'
import type { AiVaultSession } from '../contracts/ai-vault-types'
import {
  buildWorktreeCandidates,
  compareWorktreeCandidates,
  type WorktreeCandidate
} from './ai-vault-session-worktree-candidates'
import type { Worktree } from '../../worktree/types'
import { matchAiVaultSessionCwdCandidates } from '../scanning/ai-vault-session-cwd-candidates'

/** The workspace fields that decide ownership; folder workspaces pass their folder row. */
export type AiVaultSessionOwnerWorkspace = Pick<
  Worktree,
  'id' | 'path' | 'repoId' | 'displayName'
> &
  Partial<
    Pick<
      Worktree,
      'hostId' | 'isArchived' | 'priorWorktreeIds' | 'branch' | 'isMainWorktree' | 'taskFolderRoot'
    >
  >

export type AiVaultSessionOwnerRepo = {
  id: string
  connectionId?: string | null
  executionHostId?: string | null
}

export type AiVaultSessionWorktreeStatus = 'current' | 'active' | 'archived' | 'unavailable'

export type AiVaultSessionWorktreeInfo = {
  status: AiVaultSessionWorktreeStatus
  label: string
  path: string
  worktreeId?: string
}

export function resolveAiVaultSessionWorktreeInfo({
  session,
  repos = [],
  worktrees,
  activeWorktreeId,
  paneOwnerWorkspaceId
}: {
  session: AiVaultSession
  repos?: readonly AiVaultSessionOwnerRepo[]
  worktrees: readonly AiVaultSessionOwnerWorkspace[]
  activeWorktreeId: string | null
  paneOwnerWorkspaceId?: string | null
}): AiVaultSessionWorktreeInfo | null {
  return withAiVaultCurrentWorktreeStatus(
    resolveWorktreeInfoFromCandidates(
      session,
      buildWorktreeCandidates(worktrees, repos),
      paneOwnerWorkspaceId
    ),
    activeWorktreeId
  )
}

/** Stamp current at read time so workspace switches do not rebuild the session map. */
export function withAiVaultCurrentWorktreeStatus(
  worktreeInfo: AiVaultSessionWorktreeInfo | null,
  activeWorktreeId: string | null
): AiVaultSessionWorktreeInfo | null {
  if (!worktreeInfo?.worktreeId || worktreeInfo.worktreeId !== activeWorktreeId) {
    return worktreeInfo
  }
  return worktreeInfo.status === 'current' ? worktreeInfo : { ...worktreeInfo, status: 'current' }
}

function resolveWorktreeInfoFromCandidates(
  session: AiVaultSession,
  candidates: readonly WorktreeCandidate[],
  paneOwnerWorkspaceId?: string | null
): AiVaultSessionWorktreeInfo | null {
  const sessionHostId = normalizeExecutionHostId(session.executionHostId)
  const hostCandidates = candidates.filter(
    (candidate) => !sessionHostId || candidate.hostId === sessionHostId
  )
  // A live recorded workspace beats cwd because folder workspaces can share one path.
  const recorded = hostCandidates.find(
    (candidate) =>
      candidate.worktree.id === session.structuredSession?.workspaceId &&
      !candidate.worktree.isArchived
  )
  if (recorded) {
    return worktreeInfoFromCandidate(recorded)
  }

  if (!session.cwd) {
    return null
  }

  const matched = matchAiVaultSessionCwdCandidates(
    session,
    session.cwd,
    hostCandidates,
    paneOwnerWorkspaceId
      ? (left, right) =>
          compareWorktreeCandidates(left, right) ||
          // Equal roots on one host cannot tell shared-path folder workspaces apart; the session's own pane can.
          Number(right.worktree.id === paneOwnerWorkspaceId) -
            Number(left.worktree.id === paneOwnerWorkspaceId)
      : compareWorktreeCandidates
  )

  const best = matched[0] ?? (sessionHostId ? hostFallbackCandidate(session, hostCandidates) : null)
  if (!best) {
    return {
      status: 'unavailable',
      label: aiVaultWorktreeCompactPath(session.cwd),
      path: session.cwd
    }
  }

  return worktreeInfoFromCandidate(best)
}

/** No workspace holds the cwd on its host (e.g. a hidden worktree): the project's workspace on the same branch there, else its main checkout. */
function hostFallbackCandidate(
  session: Pick<AiVaultSession, 'cwd' | 'branch'>,
  hostCandidates: readonly WorktreeCandidate[]
): WorktreeCandidate | null {
  const cwdSegments = new Set(
    normalizeRuntimePathSeparators(session.cwd ?? '')
      .split('/')
      .filter(Boolean)
  )
  const live = hostCandidates.filter(
    (candidate) => candidate.status === 'active' && candidate.source === 'current-path'
  )
  // ponytail: the project is the repo whose main checkout's folder names a cwd segment, as Orca lays
  // out worktrees (<root>/<Repo>/<name>); a recorded repo id would be exact.
  const main = live.find(
    (candidate) =>
      candidate.worktree.isMainWorktree &&
      cwdSegments.has(aiVaultWorktreeCompactPath(candidate.path).split('/').pop() ?? '')
  )
  if (!main) {
    return null
  }
  const branch = session.branch ? stripBranchRef(session.branch) : ''
  return (
    (branch
      ? live.find(
          (candidate) =>
            candidate.worktree.repoId === main.worktree.repoId &&
            stripBranchRef(candidate.worktree.branch ?? '') === branch
        )
      : undefined) ?? main
  )
}

function stripBranchRef(branch: string): string {
  return branch.trim().replace(/^refs\/heads\//, '')
}

function worktreeInfoFromCandidate(candidate: WorktreeCandidate): AiVaultSessionWorktreeInfo {
  return {
    status: candidate.status,
    label: candidate.worktree.displayName || aiVaultWorktreeCompactPath(candidate.path),
    path: candidate.path,
    worktreeId: candidate.worktree.id
  }
}

export function extractWorktreePathFromSessionTitle(title: string): string | null {
  const trimmed = title.trim()
  if (!trimmed) {
    return null
  }

  const suffixMatch = trimmed.match(/\s-\s*Worktree:\s*(.+)$/i)
  if (suffixMatch?.[1]) {
    return suffixMatch[1].trim()
  }

  const inlineMatch = trimmed.match(/\bWorktree:\s*(.+)$/i)
  return inlineMatch?.[1]?.trim() ?? null
}

export function resolveAiVaultSessionWorktreeDisplay(args: {
  session: AiVaultSession
  repos?: readonly AiVaultSessionOwnerRepo[]
  worktrees: readonly AiVaultSessionOwnerWorkspace[]
  activeWorktreeId: string | null
}): AiVaultSessionWorktreeInfo | null {
  return withAiVaultCurrentWorktreeStatus(
    resolveWorktreeDisplayFromCandidates(
      args.session,
      buildWorktreeCandidates(args.worktrees, args.repos ?? [])
    ),
    args.activeWorktreeId
  )
}

function resolveWorktreeDisplayFromCandidates(
  session: AiVaultSession,
  candidates: readonly WorktreeCandidate[],
  paneOwnerWorkspaceId?: string | null
): AiVaultSessionWorktreeInfo | null {
  const resolved = resolveWorktreeInfoFromCandidates(session, candidates, paneOwnerWorkspaceId)
  if (resolved) {
    return resolved
  }

  const cwd = session.cwd?.trim()
  if (cwd) {
    return unavailableWorktreeInfo(cwd)
  }

  const titlePath = extractWorktreePathFromSessionTitle(session.title)
  if (titlePath) {
    return unavailableWorktreeInfo(titlePath)
  }

  const branch = session.branch?.trim()
  if (branch) {
    return {
      status: 'unavailable',
      label: branch,
      path: branch
    }
  }

  return null
}

/** Precompute candidates once and cache per-session ownership per pane-owner hint across streaming batches. */
export function createAiVaultSessionWorktreeResolver(args: {
  repos: readonly AiVaultSessionOwnerRepo[]
  worktrees: readonly AiVaultSessionOwnerWorkspace[]
}): (
  session: AiVaultSession,
  paneOwnerWorkspaceId?: string | null
) => AiVaultSessionWorktreeInfo | null {
  const candidates = buildWorktreeCandidates(args.worktrees, args.repos)
  const bySession = new WeakMap<
    AiVaultSession,
    { paneOwnerWorkspaceId: string | null; resolved: AiVaultSessionWorktreeInfo | null }
  >()
  return (session, paneOwnerWorkspaceId = null) => {
    const cached = bySession.get(session)
    if (cached && cached.paneOwnerWorkspaceId === paneOwnerWorkspaceId) {
      return cached.resolved
    }
    const resolved = resolveWorktreeDisplayFromCandidates(session, candidates, paneOwnerWorkspaceId)
    bySession.set(session, { paneOwnerWorkspaceId, resolved })
    return resolved
  }
}

/** Session id to owning workspace, without the active-worktree stamp so workspace switches reuse it. */
export function buildAiVaultSessionWorktreeMap(args: {
  sessions: readonly AiVaultSession[]
  repos: readonly AiVaultSessionOwnerRepo[]
  worktrees: readonly AiVaultSessionOwnerWorkspace[]
}): ReadonlyMap<string, AiVaultSessionWorktreeInfo> {
  const resolveWorktree = createAiVaultSessionWorktreeResolver({
    repos: args.repos,
    worktrees: args.worktrees
  })
  return new Map(
    args.sessions.flatMap((session) => {
      const worktreeInfo = resolveWorktree(session)
      return worktreeInfo ? [[session.id, worktreeInfo] as const] : []
    })
  )
}

export function canJumpToAiVaultSessionWorktree(
  worktreeInfo: AiVaultSessionWorktreeInfo | null
): boolean {
  return Boolean(
    worktreeInfo?.worktreeId &&
    worktreeInfo.status !== 'archived' &&
    worktreeInfo.status !== 'unavailable'
  )
}

export function aiVaultWorktreeCompactPath(pathValue: string): string {
  const parts = normalizeRuntimePathSeparators(pathValue).split('/').filter(Boolean)
  if (parts.length >= 2) {
    return parts.slice(-2).join('/')
  }
  return parts[0] ?? pathValue
}

function unavailableWorktreeInfo(pathValue: string): AiVaultSessionWorktreeInfo {
  return {
    status: 'unavailable',
    label: aiVaultWorktreeCompactPath(pathValue),
    path: pathValue
  }
}
