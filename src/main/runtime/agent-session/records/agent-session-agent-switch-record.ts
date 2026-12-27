import { createHash } from 'node:crypto'
import { agentSessionOperationKey } from '../../../../shared/agent-session/lifecycle/operations/agent-session-operation-ledger'
import { agentSessionRefusalError } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import {
  AGENT_CHAT_PERMISSION_PENDING,
  isAgentChatPermissionMode
} from '../../../../shared/agent-launch/permissions/agent-chat-permission-mode'
import { savableChatPermissionModes } from '../../../../shared/agent-launch/permissions/agent-chat-permission-support'
import { cancelAgentSessionUsageLimitContinue } from '../../../../shared/agent-session/lifecycle/stopping/agent-session-usage-limit-continue'
import {
  MAX_AGENT_SESSION_RETIRED_CONVERSATIONS,
  withAgentSessionProviderSegment,
  type AgentSessionAgentSwitchKind,
  type AgentSessionPendingHandoff,
  type AgentSessionRetiredConversations
} from '../../../../shared/agent-session/conversation-context/agent-session-agent-switch'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import type { AgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { UsageLimitContinueIdentity } from '../../../../shared/agent-session/lifecycle/stopping/agent-session-usage-limit-continue'
import type { AgentSessionStoreState } from './agent-session-store-state'
import { withoutAgentSessionInstructionsKey } from './agent-session-instructions-receipt'

/** A chat moving to another account (same agent, resumed) or another agent (fresh context). */
export type AgentSessionAgentSwitch = {
  sessionId: string
  fence: number
  /** Hash of the switch's operation key; names the boundary, segment and handoff. */
  switchId: string
  kind: AgentSessionAgentSwitchKind
  provider: string
  /** Agent switches only: the new agent's home. An account switch keeps the record's own. */
  accountHome?: AgentSessionAccountHome
  /** Null: follow the host's selection. */
  accountChoice: string | null
  /** Moving to the cloud: the login it may run on from now on. */
  cloudRun?: AgentSessionRecord['cloudRun']
  pendingHandoff?: AgentSessionPendingHandoff
  /** Agent switches only: the old chain's Session History row ids, read on main because the agent
   *  metadata must stay out of the journal worker. Absent: the links' native ids. */
  retiredProviderSessionIds?: string[]
  /** The usage-limit cut the chat stopped on; a person's switch withdraws its automatic continue. */
  withdrawCut?: UsageLimitContinueIdentity
  now: number
}

export function agentSessionAgentSwitchId(callerKey: string, operationId: string): string {
  return createHash('sha256').update(agentSessionOperationKey(callerKey, operationId)).digest('hex')
}

/** The record moves only while no owner runs, as a clear does; the journal publishes its marker. */
export function commitAgentSessionAgentSwitchRecord(
  state: AgentSessionStoreState,
  change: AgentSessionAgentSwitch
): void {
  const source = state.records.get(change.sessionId)
  if (!source || source.lease.runtimeFence !== change.fence) {
    throw agentSessionRefusalError('agent_session_checkpoint_stale', { reason: 'leaseMoved' })
  }
  if (source.lease.ownerProcess !== null || source.lease.claimStatus !== 'released') {
    throw agentSessionRefusalError('agent_session_ownership_unknown', { reason: 'leaseMoved' })
  }
  state.records.set(change.sessionId, switchedAgentSessionRecord(source, change))
}

export function switchedAgentSessionRecord(
  source: AgentSessionRecord,
  change: Omit<AgentSessionAgentSwitch, 'sessionId' | 'fence'>
): AgentSessionRecord {
  const withdrawn = change.withdrawCut
    ? cancelAgentSessionUsageLimitContinue(source, change.withdrawCut)
    : source
  // The first stretch is the chat as it was created, before any switch.
  const segments = withAgentSessionProviderSegment(
    withdrawn.providerSegments ?? [
      {
        provider: source.provider,
        ...(source.accountChoice ? { accountChoice: source.accountChoice } : {}),
        startedAt: source.createdAt
      }
    ],
    {
      provider: change.provider,
      ...(change.accountChoice ? { accountChoice: change.accountChoice } : {}),
      startedAt: change.now,
      switchOperationId: change.switchId
    }
  )
  const { accountChoice: _account, ...rest } = withdrawn
  const moved: AgentSessionRecord = {
    ...rest,
    ...(change.accountChoice ? { accountChoice: change.accountChoice } : {}),
    providerSegments: segments,
    updatedAt: change.now
  }
  // An earlier agent switch's handoff stays owed until a turn takes it.
  if (change.kind === 'account') {
    return moved
  }
  // Another agent: its options, launch args, launches, staged target and conversation are the old agent's.
  const {
    options: _options,
    launchArgs: _launchArgs,
    launchedAccount: _launched,
    acquiredAccount: _acquired,
    stagedTargetSelection: _staged,
    pendingModelChange: _pendingModel,
    pendingHandoff: _pending,
    cloudRun: _cloudRun,
    permissionMode,
    ...fresh
  } = withoutAgentSessionInstructionsKey(moved)
  const targetSupport = savableChatPermissionModes(change.provider)
  // Keep the chat's permission mode when the new agent offers it (or when delegating to the agent's own).
  const keepsMode =
    permissionMode === 'own' ||
    targetSupport?.modes.some((mode) => mode === permissionMode) === true
  // When the target agent has permission modes but lacks the previous one, require an explicit pick.
  const needsChoice =
    !keepsMode && Boolean(targetSupport?.modes.length) && isAgentChatPermissionMode(permissionMode)
  return {
    ...fresh,
    provider: change.provider,
    ...(change.accountHome ? { accountHome: change.accountHome } : {}),
    ...(change.cloudRun ? { cloudRun: change.cloudRun } : {}),
    ...(keepsMode
      ? { permissionMode }
      : needsChoice
        ? { permissionMode: AGENT_CHAT_PERMISSION_PENDING }
        : {}),
    ...(change.pendingHandoff ? { pendingHandoff: change.pendingHandoff } : {}),
    ...retiredConversations(source, change.retiredProviderSessionIds),
    providerHandleChain: [],
    lease: { ...source.lease, provenHandleLinkId: null },
    providerContextBoundary: {
      operationId: change.switchId,
      afterFence: source.lease.runtimeFence,
      clearedAt: change.now
    }
  }
}

// The old agent's rows in Session History stay this chat's once its chain is gone.
function retiredConversations(
  source: AgentSessionRecord,
  rowIds: readonly string[] | undefined
): {
  retiredConversations?: AgentSessionRetiredConversations[]
} {
  const ids = new Set(rowIds ?? source.providerHandleChain.map((link) => link.handle.nativeId))
  const retired =
    ids.size === 0
      ? source.retiredConversations
      : [
          ...(source.retiredConversations ?? []),
          {
            provider: source.provider,
            accountHome: source.accountHome,
            providerSessionIds: [...ids]
          }
        ].slice(-MAX_AGENT_SESSION_RETIRED_CONVERSATIONS)
  return retired ? { retiredConversations: retired } : {}
}

/** The new agent took the turn that carried this switch's context. */
export function withAgentSessionHandoffGiven(
  record: AgentSessionRecord,
  switchId: string
): AgentSessionRecord {
  if (record.pendingHandoff?.operationId !== switchId) {
    return record
  }
  const { pendingHandoff: _given, ...rest } = record
  return rest
}
