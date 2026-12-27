import type { AgentType } from '../../../../../shared/agent-status/contracts/agent-status-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { structuredAgentSessionSeedCatalog } from '../../../../../shared/agent-session/options/model-catalog/structured-agent-session-seed-catalog'
import { compatibleAgentModel } from '../../../../../shared/agent-session/options/model-catalog/agent-model-compatibility'
import { PLAN_MODE_AGENTS } from '#shared/agent-session/options/permissions/agent-session-interaction-mode'
import type { StructuredAgentSessionOptionState } from '../../../../../shared/agent-session/options/structured-agent-session-options'
import { structuredAgentSessionFirstFrameOptionState } from '../../../../../shared/agent-session/options/view/structured-agent-session-first-frame'
import { readHostModelCatalogSnapshot } from '@/runtime/native-chat/model-catalogs/host-model-catalog-snapshots'
import {
  readLastKnownChatSelection,
  rememberLastKnownChatSelection
} from '@/runtime/native-chat/session-identity/last-known-chat-selection'

/** Persists the host-confirmed account, model and effort for this session so reopens show them on frame 0. */
export function rememberAnsweredChatOptionState(
  target: RuntimeClientTarget,
  sessionId: string,
  agent: AgentType,
  owned: boolean,
  optionState: StructuredAgentSessionOptionState
): void {
  if (!owned || !optionState.optionsAnswerPresent) {
    return
  }
  const model =
    typeof optionState.record.values.model?.value === 'string'
      ? optionState.record.values.model.value
      : undefined
  const effort = optionState.record.values.effort?.value
  rememberLastKnownChatSelection(target, sessionId, {
    agent,
    accountChoice: optionState.accountChoice ?? null,
    ...(model ? { model, effort: typeof effort === 'string' ? effort : null } : {})
  })
}

/** The first frame from the host's saved list and this session's last known selection when held. */
export function firstFrameOptionState(
  agent: AgentType,
  target: RuntimeClientTarget,
  launch: { newLaunch: boolean; worktree?: string; seedsModel: boolean; sessionId?: string }
): StructuredAgentSessionOptionState {
  const state = structuredAgentSessionFirstFrameOptionState(
    agent,
    structuredAgentSessionSeedCatalog(agent),
    readHostModelCatalogSnapshot(target, agent, launch),
    launch
  )
  // A paired host may predate Plan mode, so its own options answer decides.
  const base =
    launch.newLaunch && target.kind === 'local' && PLAN_MODE_AGENTS.has(agent)
      ? { ...state, interactionModeSupported: true }
      : state
  if (launch.newLaunch || !launch.sessionId) {
    return base
  }
  const cached = readLastKnownChatSelection(target, launch.sessionId)
  if (!cached || (cached.agent !== undefined && cached.agent !== agent)) {
    return base
  }
  const cachedModel = compatibleAgentModel(agent, cached.model)
  const record =
    cachedModel && base.record.values.model === undefined
      ? {
          ...base.record,
          values: {
            ...base.record.values,
            model: { value: cachedModel, source: 'reported' as const },
            ...(cached.effort
              ? { effort: { value: cached.effort, source: 'reported' as const } }
              : {})
          }
        }
      : base.record
  const accountChoice =
    typeof cached.accountChoice === 'string' ? cached.accountChoice : base.accountChoice
  return record === base.record && accountChoice === base.accountChoice
    ? base
    : { ...base, record, ...(accountChoice !== undefined ? { accountChoice } : {}) }
}
