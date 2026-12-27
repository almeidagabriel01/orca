import { getAiVaultResumeWorkspaceWslDistro } from '@/lib/agent-session/resume/history/ai-vault-resume-shell'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { canResumeAiVaultSessionOnTarget } from '../../../../../../shared/ai-vault/resume/ai-vault-resume-target'
import {
  getAiVaultResumeWorkspaceExecutionHostId,
  getAiVaultResumeWorkspaceTargetStatus
} from '@/lib/agent-session/resume/history/ai-vault-resume-target'
import {
  isAiVaultSessionResumableContent,
  type AiVaultSession
} from '../../../../../../shared/ai-vault/contracts/ai-vault-types'
import type { AppState } from '@/store/types'
import { getIndexedWorktreeMap } from '@/store/slices/worktrees/listing/worktree-catalog-index'
import { translate } from '@/i18n/i18n'
import { getTranslatedExecutionHostLabel } from '@/runtime/hosts/display/execution-host-label'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import {
  aiVaultOtherMachineOfflineReason,
  aiVaultOtherMachineUnknownReason,
  resolveAiVaultOtherMachineOrigin
} from '@/components/right-sidebar/ai-vault/session-actions/ai-vault-session-other-machine'
import type { Translate } from '@/i18n/use-translate'
import { parseWorkspaceKey } from '../../../../../../shared/workspace/identity/workspace-scope'
import { aiVaultResumeInSessionWorkspaceLabel } from './ai-vault-session-worktree-affordances'
import {
  aiVaultSessionResumeWorktreeIds,
  resolveAiVaultSessionWorktreeInfo,
  type AiVaultSessionWorktreeInfo
} from '../../../../../../shared/ai-vault/session-display/ai-vault-session-worktree'
import type { AiVaultSessionOwnerWorkspace } from '#shared/ai-vault/session-display/ai-vault-session-worktree-candidates'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'

export type FloatingSessionOwnerWorkspace = Worktree &
  Pick<AiVaultSessionOwnerWorkspace, 'exactPathOnly'>

export type AiVaultSessionResumeTargetState = Pick<
  AppState,
  'folderWorkspaces' | 'projectGroups' | 'repos' | 'worktreesByRepo'
> &
  Partial<Pick<AppState, 'activeRepoId' | 'activeWorktreeId' | 'projects' | 'settings'>> & {
    floatingWorkspace?: FloatingSessionOwnerWorkspace | null
  }

export type AiVaultSessionResumeState = {
  blocked: boolean
  worktreeId: string | null
  usesSessionWorktree: boolean
  /** Shown in place of Resume when it cannot run. */
  unavailableReason?: string
  /** A synced copy's recording host, by name. */
  originHostLabel?: string
  /** A synced copy's recording host, and its workspace there even while that host is offline. */
  originHostId?: ExecutionHostId
  originWorktreeId?: string
  /** The row's own host, by name, and whether it is disconnected; unset for synced copies. */
  hostLabel?: string
  hostOffline?: boolean
}

export type AiVaultSessionResumeAction = {
  worktreeId: string | null
  disabled: boolean
}

export type AiVaultSessionResumeActions = {
  worktree: AiVaultSessionResumeAction
  newTab: AiVaultSessionResumeAction
}

export function resolveAiVaultSessionResumeState(args: {
  sessionFilePath: string | null
  sessionExecutionHostId?: AiVaultSession['executionHostId'] | null
  worktreeInfo: AiVaultSessionWorktreeInfo | null
  activeWorktreeId: string | null
  worktrees: readonly Worktree[]
  repos: readonly Repo[]
  targetState?: AiVaultSessionResumeTargetState
}): AiVaultSessionResumeState {
  const sessionWorktreeIds = aiVaultSessionResumeWorktreeIds(args.worktreeInfo)
  const candidateWorktreeIds = new Set(sessionWorktreeIds)
  if (args.activeWorktreeId) {
    candidateWorktreeIds.add(args.activeWorktreeId)
  }
  const targetState = resolveAiVaultResumeTargetState(args)

  for (const worktreeId of candidateWorktreeIds) {
    const targetId = resolveSupportedResumeWorktreeId({
      sessionFilePath: args.sessionFilePath,
      sessionExecutionHostId: args.sessionExecutionHostId,
      worktreeId,
      targetState
    })
    if (!targetId) {
      continue
    }
    return {
      blocked: false,
      worktreeId,
      usesSessionWorktree: sessionWorktreeIds.includes(worktreeId)
    }
  }

  return {
    blocked: true,
    worktreeId: null,
    usesSessionWorktree: false
  }
}

export function resolveAiVaultHistorySessionResumeState(
  args: Omit<
    Parameters<typeof resolveAiVaultSessionResumeState>[0],
    'sessionFilePath' | 'sessionExecutionHostId'
  > & {
    session: AiVaultSession
    /** Runtime hosts known to be disconnected. */
    isHostOffline?: (hostId: ExecutionHostId) => boolean
    hostLabel?: (hostId: ExecutionHostId) => string
    paneOwnerWorkspaceId?: string | null
  }
): AiVaultSessionResumeState {
  if (args.session.recordedOnOtherMachine) {
    return resolveAiVaultOtherMachineResumeState(args)
  }
  const child = Boolean(args.session.subagent)
  const hostId = args.session.executionHostId
  const state = resolveAiVaultSessionResumeState({
    ...args,
    sessionFilePath: args.session.filePath,
    sessionExecutionHostId: args.session.executionHostId,
    worktreeInfo: child
      ? resolveAiVaultSessionWorktreeInfo({
          session: args.session,
          worktrees: args.worktrees,
          repos: args.repos,
          activeWorktreeId: args.activeWorktreeId,
          paneOwnerWorkspaceId: args.paneOwnerWorkspaceId
        })
      : args.worktreeInfo,
    // Lazy children are absent from the panel map; never resume them in an unrelated active workspace.
    activeWorktreeId: child ? null : args.activeWorktreeId
  })
  return {
    ...state,
    ...(args.hostLabel ? { hostLabel: args.hostLabel(hostId) } : {}),
    ...(args.isHostOffline?.(hostId) ? { hostOffline: true } : {})
  }
}

// A synced copy resumes only where it was recorded, in the workspace that holds its cwd there.
function resolveAiVaultOtherMachineResumeState(
  args: Parameters<typeof resolveAiVaultHistorySessionResumeState>[0]
): AiVaultSessionResumeState {
  const origin = resolveAiVaultOtherMachineOrigin(args)
  const blocked = { blocked: true, worktreeId: null, usesSessionWorktree: false }
  if (!origin) {
    return { ...blocked, unavailableReason: aiVaultOtherMachineUnknownReason() }
  }
  const originHostLabel = (args.hostLabel ?? getTranslatedExecutionHostLabel)(origin.hostId)
  const named = { originHostLabel, originHostId: origin.hostId }
  if (args.isHostOffline?.(origin.hostId)) {
    return {
      ...blocked,
      ...named,
      originWorktreeId: origin.worktreeInfo.worktreeId,
      unavailableReason: aiVaultOtherMachineOfflineReason(originHostLabel)
    }
  }
  const state = resolveAiVaultSessionResumeState({
    ...args,
    sessionFilePath: args.session.filePath,
    sessionExecutionHostId: origin.hostId,
    worktreeInfo: origin.worktreeInfo,
    // Never fall back to the active workspace: it may sit on the copy's host.
    activeWorktreeId: null
  })
  return state.blocked
    ? { ...state, ...named, unavailableReason: aiVaultOtherMachineUnknownReason() }
    : { ...state, ...named }
}

export function resolveAiVaultSessionResumeActions(args: {
  sessionFilePath: string | null
  sessionExecutionHostId?: AiVaultSession['executionHostId'] | null
  worktreeInfo: AiVaultSessionWorktreeInfo | null
  activeWorktreeId: string | null
  worktrees: readonly Worktree[]
  repos: readonly Repo[]
  targetState?: AiVaultSessionResumeTargetState
}): AiVaultSessionResumeActions {
  const targetState = resolveAiVaultResumeTargetState(args)
  const sessionWorktreeIds = aiVaultSessionResumeWorktreeIds(args.worktreeInfo)
  const sessionTargetId = sessionWorktreeIds.find((worktreeId) =>
    resolveSupportedResumeWorktreeId({
      sessionFilePath: args.sessionFilePath,
      sessionExecutionHostId: args.sessionExecutionHostId,
      worktreeId,
      targetState
    })
  )
  const sessionWorktreeId = sessionTargetId ?? sessionWorktreeIds[0] ?? null
  const activeTargetId = resolveSupportedResumeWorktreeId({
    sessionFilePath: args.sessionFilePath,
    sessionExecutionHostId: args.sessionExecutionHostId,
    worktreeId:
      args.activeWorktreeId && args.activeWorktreeId !== sessionWorktreeId
        ? args.activeWorktreeId
        : null,
    targetState
  })

  return {
    worktree: {
      worktreeId: sessionWorktreeId,
      disabled: !sessionTargetId
    },
    newTab: {
      worktreeId:
        args.activeWorktreeId && args.activeWorktreeId !== sessionWorktreeId
          ? args.activeWorktreeId
          : null,
      disabled: !activeTargetId
    }
  }
}

export function isKnownAiVaultResumeWorkspaceTarget(
  state: AiVaultSessionResumeTargetState,
  workspaceId: string | null
): boolean {
  if (!workspaceId) {
    return false
  }
  if (state.floatingWorkspace?.id === workspaceId) {
    return true
  }

  const workspaceKey = parseWorkspaceKey(workspaceId)
  if (workspaceKey?.type === 'folder') {
    return selectFolderWorkspaces(state).some(
      (workspace) => workspace.id === workspaceKey.folderWorkspaceId
    )
  }

  const worktreeId = workspaceKey?.type === 'worktree' ? workspaceKey.worktreeId : workspaceId
  return getIndexedWorktreeMap(selectWorktreesByRepo(state)).has(worktreeId)
}

function resolveSupportedResumeWorktreeId(args: {
  sessionFilePath: string | null
  sessionExecutionHostId?: AiVaultSession['executionHostId'] | null
  worktreeId: string | null
  targetState: AiVaultSessionResumeTargetState
}): string | null {
  if (!args.worktreeId) {
    return null
  }

  if (!isKnownAiVaultResumeWorkspaceTarget(args.targetState, args.worktreeId)) {
    return null
  }

  const targetStatus = getAiVaultResumeWorkspaceTargetStatus(args.targetState, args.worktreeId)
  const targetExecutionHostId = getAiVaultResumeWorkspaceExecutionHostId(
    args.targetState,
    args.worktreeId
  )
  if (
    !canResumeAiVaultSessionOnTarget({
      sessionFilePath: args.sessionFilePath,
      sessionExecutionHostId: args.sessionExecutionHostId,
      targetStatus,
      targetExecutionHostId,
      targetWslDistro: getAiVaultResumeWorkspaceWslDistro(args.targetState, args.worktreeId)
    })
  ) {
    return null
  }

  return args.worktreeId
}

function resolveAiVaultResumeTargetState(args: {
  worktrees: readonly Worktree[]
  repos: readonly Repo[]
  targetState?: AiVaultSessionResumeTargetState
}): AiVaultSessionResumeTargetState {
  if (args.targetState) {
    return args.targetState
  }
  const worktreesByRepo: AiVaultSessionResumeTargetState['worktreesByRepo'] = {}
  for (const worktree of args.worktrees) {
    worktreesByRepo[worktree.repoId] = [...(worktreesByRepo[worktree.repoId] ?? []), worktree]
  }
  return {
    folderWorkspaces: [],
    projectGroups: [],
    repos: [...args.repos],
    worktreesByRepo
  }
}

// Require real turns; blocked CLI sessions may still copy commands, but native-owned sessions must reopen natively.
export function aiVaultSessionRowResumeGating(
  session: Pick<AiVaultSession, 'messageCount' | 'previewMessages' | 'structuredSession'>,
  state: Pick<AiVaultSessionResumeState, 'blocked'> | null
): { resumeDisabled: boolean; canCopyResumeCommand: boolean } {
  const hasResumableContent = isAiVaultSessionResumableContent(session)
  return {
    resumeDisabled: (state?.blocked ?? true) || !hasResumableContent,
    canCopyResumeCommand: hasResumableContent && !session.structuredSession
  }
}

export function aiVaultSessionResumeLabel(
  state: Pick<AiVaultSessionResumeState, 'usesSessionWorktree'> &
    Partial<Pick<AiVaultSessionResumeState, 'worktreeId' | 'originHostLabel'>>,
  t: Translate = translate
): string {
  if (state.originHostLabel) {
    return t('components.agentSessionContinuation.continueOnHost', 'Continue on {{host}}', {
      host: state.originHostLabel
    })
  }
  if (state.usesSessionWorktree) {
    return aiVaultResumeInSessionWorkspaceLabel(state.worktreeId, t)
  }
  return t('auto.components.right.sidebar.AiVaultSessionRow.resumeInNewTab', 'Resume in New Tab')
}
