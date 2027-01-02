import { createHash } from 'node:crypto'
import { cloudStatusOf } from '#shared/agent-launch/cloud/cloud-run-contract'
import type { CloudChatStatusFacts } from '../../../cloud-chat/launch/cloud-chat-status-watch'
import { isAgentSessionInteractionMode } from '#shared/agent-session/options/permissions/agent-session-interaction-mode'
import {
  structuredAgentSessionRuntimeFallbackModel,
  structuredAgentSessionRuntimePermission,
  structuredAgentSessionRuntimeSteering
} from '../options/structured-agent-session-ran-options'
import type { AgentSessionConversationView } from '#shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import type { AccountSwitchHold } from '../recovery/structured-agent-session-switch-verdicts'
import type { AgentSessionStatusSummary } from '#shared/agent-session/agent-session-wire'
import {
  normalizeOptionalField,
  AGENT_MODEL_MAX_LENGTH
} from '#shared/agent-status/contracts/agent-status-field-normalization'

import type { StructuredAgentSessionStatusState } from './structured-agent-session-status-journal-projection'
import type {
  StructuredAgentSessionProviderChild,
  StructuredChatNamingFailure
} from '../host/structured-agent-session-host-types'
import { structuredAgentSessionProviderSessionMetadata } from '../publication/history/structured-agent-session-history-result'
import { agentSessionPinnedLaunchDirectory } from '../../../runtime/agent-session/records/agent-session-record-launch-directory'
import { isAgentChatPermissionMode } from '#shared/agent-launch/permissions/agent-chat-permission-mode'
import type {
  StructuredAgentSessionStatusFeedDeps,
  StatusPublication
} from './structured-agent-session-status-feed-deps'
import { claudeLaunchedAccount } from './claude-launched-account'
import { structuredStatusSummariesEqual } from './structured-agent-session-status-summary-equality'
import { structuredAgentRuntimeMetadata } from '../../../runtime/agent-session/installation/structured-agent-runtime-metadata'
import { structuredAgentSessionAwaitsAnswer } from '#shared/agent-session/view/structured-agent-session-async-questions'

export function structuredAgentSessionStatusSummary({
  sessionId,
  session,
  lastActivityAt,
  record,
  launchAccountChoice,
  state,
  stopping,
  compacting,
  retrying,
  replyItemEvents,
  starting,
  usageLimitContinue,
  runningPermissionMode,
  childWork,
  namingFailure,
  cloudRead,
  now
}: {
  sessionId: string
  session: {
    params: {
      location: AgentSessionConversationView['location']
      provider: AgentSessionConversationView['provider']
    }
    child?: StructuredAgentSessionProviderChild | null
    restartResume?: AgentSessionStatusSummary['restartResume']
  }
  lastActivityAt: number
  record: AgentSessionConversationView | null
  /** The account the chat launches on (its own, else its project's default); absent: its own. */
  launchAccountChoice?: string
  state: StructuredAgentSessionStatusState
  starting?: boolean
  usageLimitContinue?: AgentSessionStatusSummary['usageLimitContinue']
  runningPermissionMode?: string
  stopping: boolean
  compacting?: boolean
  retrying?: AgentSessionStatusSummary['retrying']
  replyItemEvents?: readonly string[]
  childWork: Pick<AgentSessionStatusSummary, 'children' | 'backgroundTasks'>
  namingFailure: StructuredChatNamingFailure | undefined
  /** What a cloud chat's bridge last said about reading its session. */
  cloudRead?: CloudChatStatusFacts
  now: () => number
}): AgentSessionStatusSummary {
  const { openAsyncQuestion, ...projected } = state.summary
  const request = state.latestRequest
  const skippedThrough = record?.asyncQuestionsSkippedThrough
  const providerSession = structuredAgentSessionProviderSessionMetadata(record)
  // Acknowledged record options remain authoritative across model switches.
  const model = normalizeOptionalField(record?.options?.model, AGENT_MODEL_MAX_LENGTH)
  const permissionMode = record?.permissionMode
  // Published so another device's pick moves the client's option stamp.
  const effort = record?.options?.effort
  const ultracode = record?.options?.ultracode
  const fastMode = record?.options?.fastMode
  const serviceTier = record?.options?.serviceTier
  const accountChoice = launchAccountChoice ?? record?.accountChoice
  const interactionMode = record?.options?.interactionMode
  const launchedAccount = claudeLaunchedAccount(record)
  const fallbackModel = session.child
    ? structuredAgentSessionRuntimeFallbackModel(session.child)
    : undefined
  const steering = session.child ? structuredAgentSessionRuntimeSteering(session.child) : undefined
  const launchDirectory = record ? agentSessionPinnedLaunchDirectory(record) : undefined
  const cloud = record ? cloudStatusOf(record).cloud : undefined
  return {
    sessionId,
    ...(usageLimitContinue ? { usageLimitContinue } : {}),
    workspaceId: session.params.location.workspaceId,
    agent: record ? record.provider : session.params.provider,
    ...(record ? { providerSwitchedAtFence: record.providerSwitchedAtFence ?? 0 } : {}),
    ...(session.child || starting
      ? {
          hostExecutionOwned: true as const,
          hostExecutionPhase: session.child?.phase ?? 'starting'
        }
      : {}),
    ...(session.child?.phase === 'starting' && session.child.startingMcpServers?.length
      ? { startingMcpServers: session.child.startingMcpServers }
      : {}),
    ...(session.restartResume ? { restartResume: { phase: session.restartResume.phase } } : {}),
    ...projected,
    ...(projected.turnOutcome === 'interruption' &&
      request?.kind === 'turn' && {
        interruptedTurnKey: createHash('sha256')
          .update(JSON.stringify([request.id, request.startedAt]))
          .digest('hex')
      }),
    personSentAt: projected.personSentAt ?? 0,
    ...(state.pendingPromptIds.length ? { pendingPromptIds: state.pendingPromptIds } : {}),
    ...(structuredAgentSessionAwaitsAnswer(openAsyncQuestion, skippedThrough)
      ? { awaitsAnswer: true as const, awaitsQuestion: openAsyncQuestion }
      : {}),
    ...(skippedThrough ? { asyncQuestionsSkippedThrough: skippedThrough } : {}),
    ...(record?.cloudWorkers ? { cloudWorkers: record.cloudWorkers } : {}),
    ...(cloud ? { cloud: { ...cloud, ...cloudRead } } : {}),
    runtimePermission: structuredAgentSessionRuntimePermission(session.child ?? undefined),
    // Only a working session is still being stopped; any other status already ended that work.
    ...(stopping && projected.status === 'working' ? { stopping: true as const } : {}),
    // The host's own live activity: gone with the agent, whatever it last said.
    ...(compacting && session.child && projected.status === 'working'
      ? { compacting: true as const }
      : {}),
    ...(retrying && session.child && projected.status === 'working' ? { retrying } : {}),
    ...(replyItemEvents?.length ? { replyItemEvents } : {}),
    ...(record?.rewind?.phase === 'prepared' || record?.rewind?.phase === 'provider-succeeded'
      ? { rewindBlockedReason: 'outcome-unknown' as const }
      : {}),
    ...(model ? { model } : {}),
    ...(fallbackModel ? { fallbackModel } : {}),
    ...(steering ? { steering } : {}),
    ...(isAgentChatPermissionMode(permissionMode) ? { permissionMode } : {}),
    ...(session.child?.permissionMode
      ? {
          launchPermissionMode: session.child.permissionMode,
          runningPermissionMode: runningPermissionMode ?? session.child.permissionMode
        }
      : {}),
    ...(effort ? { effort } : {}),
    ...(ultracode ? { ultracode } : {}),
    ...(fastMode ? { fastMode } : {}),
    ...(serviceTier ? { serviceTier } : {}),
    ...(accountChoice ? { accountChoice } : {}),
    ...(launchedAccount ? { launchedAccount } : {}),
    ...(isAgentSessionInteractionMode(interactionMode) ? { interactionMode } : {}),
    ...(record?.stagedTargetSelection
      ? { stagedTargetSelection: record.stagedTargetSelection }
      : {}),
    ...childWork,
    ...(providerSession ? { providerSession } : {}),
    ...(launchDirectory ? { launchDirectory } : {}),
    ...structuredSummaryHostProgram(record),
    ...structuredSummaryConversationNaming(record, namingFailure),
    ...(typeof record?.sleptAt === 'number' ? { sleptAt: record.sleptAt } : {}),
    updatedAt: lastActivityAt || now()
  }
}

/** Marks chats whose pinned account runs a host program, which need no managed install. */
export function structuredSummaryHostProgram(
  record: Pick<
    AgentSessionConversationView,
    'provider' | 'accountHome' | 'providerHandleChain'
  > | null
): Pick<AgentSessionStatusSummary, 'hostProgram' | 'ownLogin'> {
  const definition = record && structuredAgentRuntimeMetadata(record.provider)?.definition
  if (!record || !definition?.runsHostProgram?.(record.accountHome)) {
    return {}
  }
  // Before its first conversation a chat follows the saved method, so it keeps no login yet.
  return record.providerHandleChain.length > 0 && definition.usesOwnLogin?.(record.accountHome)
    ? { hostProgram: true, ownLogin: true }
    : { hostProgram: true }
}

type StructuredSummaryNaming = Pick<
  AgentSessionStatusSummary,
  | 'conversationName'
  | 'namingError'
  | 'conversationNameSource'
  | 'forkedFrom'
  | 'continuedTo'
  | 'movedTo'
  | 'movedFrom'
  | 'unused'
  | 'noPrompt'
>

/** The record's name, its provenance, and the failure to replace it only while that is still the
 *  name. `forkedFrom` is always present for a record, so clients read the frame as authoritative. */
export function structuredSummaryConversationNaming(
  record: AgentSessionConversationView | null,
  failure: StructuredChatNamingFailure | undefined
): StructuredSummaryNaming {
  if (!record) {
    return {}
  }
  const name = record.conversationName
  const provenance: StructuredSummaryNaming = {
    forkedFrom: record.forkedFrom
      ? {
          sessionId: record.forkedFrom.sessionId,
          ...(record.forkedFrom.plainName ? { plainName: true as const } : {}),
          ...(record.forkedFrom.sideChat ? { sideChat: true as const } : {})
        }
      : null,
    ...(record.continuedTo ? { continuedTo: record.continuedTo } : {}),
    ...(record.chatMove ? { movedTo: record.chatMove } : {}),
    ...(record.movedFrom ? { movedFrom: record.movedFrom.sessionId } : {}),
    ...(record.conversationNameSource === 'user' ? { conversationNameSource: 'user' as const } : {})
  }
  const hasActivity = Boolean(
    record.lastTurn ||
    record.providerContextBoundary ||
    record.rewind ||
    record.providerHandleChain?.length
  )
  const noPrompt = hasActivity ? {} : { noPrompt: true as const }
  const namingError =
    failure && failure.forName === (name ?? '')
      ? {
          namingError: {
            message: failure.message,
            failedAt: failure.failedAt,
            ...(failure.messageCode ? { messageCode: failure.messageCode } : {})
          }
        }
      : {}
  if (!name) {
    return record.lastTurn || record.providerContextBoundary || record.rewind
      ? { ...provenance, ...noPrompt, ...namingError }
      : { ...provenance, unused: true, ...noPrompt, ...namingError }
  }
  return { conversationName: name, ...provenance, ...noPrompt, ...namingError }
}

export function renamedStructuredStatusSummary(
  previous: AgentSessionStatusSummary,
  deps: Pick<
    StructuredAgentSessionStatusFeedDeps,
    'getConversation' | 'namingFailure' | 'launchAccountChoice'
  >,
  sessionId: string
): AgentSessionStatusSummary | null {
  const record = deps.getConversation(sessionId)
  if (
    record &&
    (previous.agent !== record.provider ||
      (previous.providerSwitchedAtFence ?? 0) !== (record.providerSwitchedAtFence ?? 0))
  ) {
    return null
  }
  const {
    conversationName: _name,
    namingError: _error,
    conversationNameSource: _source,
    forkedFrom: _forkedFrom,
    continuedTo: _continuedTo,
    movedTo: _movedTo,
    unused: _unused,
    noPrompt: _noPrompt,
    sleptAt: _sleptAt,
    model: prevModel,
    effort: prevEffort,
    ultracode: prevUltracode,
    fastMode: prevFastMode,
    serviceTier: prevServiceTier,
    interactionMode: prevInteractionMode,
    accountChoice: prevAccountChoice,
    stagedTargetSelection: prevStagedTargetSelection,
    ...rest
  } = previous
  const opts = record?.options
  const model = record ? normalizeOptionalField(opts?.model, AGENT_MODEL_MAX_LENGTH) : prevModel
  const interactionMode = record
    ? isAgentSessionInteractionMode(opts?.interactionMode)
      ? opts.interactionMode
      : undefined
    : prevInteractionMode
  const accountChoice = record
    ? (deps.launchAccountChoice?.(record) ?? record.accountChoice)
    : prevAccountChoice
  const stagedTargetSelection = record ? record.stagedTargetSelection : prevStagedTargetSelection
  const effort = record ? opts?.effort : prevEffort
  const ultracode = record ? opts?.ultracode : prevUltracode
  const fastMode = record ? opts?.fastMode : prevFastMode
  const serviceTier = record ? opts?.serviceTier : prevServiceTier
  const summary: AgentSessionStatusSummary = {
    ...rest,
    ...(record ? { agent: record.provider } : {}),
    ...structuredSummaryConversationNaming(record, deps.namingFailure?.(sessionId)),
    ...(typeof record?.sleptAt === 'number' ? { sleptAt: record.sleptAt } : {}),
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
    ...(ultracode ? { ultracode } : {}),
    ...(fastMode ? { fastMode } : {}),
    ...(serviceTier ? { serviceTier } : {}),
    ...(interactionMode ? { interactionMode } : {}),
    ...(accountChoice ? { accountChoice } : {}),
    ...(stagedTargetSelection ? { stagedTargetSelection } : {})
  }
  return structuredStatusSummariesEqual(previous, summary) ? null : summary
}

export function retainedStructuredStatusSummaries(
  publications: Iterable<StatusPublication>,
  deps: StructuredAgentSessionStatusFeedDeps
): AgentSessionStatusSummary[] {
  return [...publications].map(
    ({ summary }) => renamedStructuredStatusSummary(summary, deps, summary.sessionId) ?? summary
  )
}

export function releasedStructuredStatusSummary(
  previous: AgentSessionStatusSummary
): AgentSessionStatusSummary {
  const retained = { ...previous }
  delete retained.hostExecutionOwned
  delete retained.hostExecutionPhase
  delete retained.startingMcpServers
  delete retained.stopping
  delete retained.compacting
  delete retained.retrying
  delete retained.restartResume
  delete retained.usageLimitSwitch
  delete retained.reportedModel
  delete retained.fallbackModel
  delete retained.steering
  return { ...retained, runtimePermission: null }
}

export function withoutUsageLimitSwitch(
  summary: AgentSessionStatusSummary | undefined
): AgentSessionStatusSummary | undefined {
  if (!summary?.usageLimitSwitch) {
    return summary
  }
  const { usageLimitSwitch: _usageLimitSwitch, ...rest } = summary
  return rest
}

/** A chat held on an automatic switch reads working. Only `summary`, for clients, names the cut,
 *  and only until the account moves; the sink and observers get `held`, main's row. */
export function heldStatusSummaries(
  raw: AgentSessionStatusSummary,
  switchHeld: boolean,
  switchHold: AccountSwitchHold,
  cut: { turnItemId: string } | null
): { held: AgentSessionStatusSummary; summary: AgentSessionStatusSummary } {
  if (!switchHeld || raw.status !== 'idle') {
    return { held: raw, summary: raw }
  }
  const held = { ...raw, status: 'working' as const, turnOutcome: undefined }
  const switching = cut && (switchHold === 'pending' || switchHold === true)
  return {
    held,
    summary: switching ? { ...held, usageLimitSwitch: { turnItemId: cut.turnItemId } } : held
  }
}
