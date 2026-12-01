import type { AgentSessionMutationResult } from '../../../../../shared/agent-session/agent-session-wire'
import type {
  AgentSessionAgentSwitchResult,
  AgentSessionAgentSwitchTarget
} from '../../../../../shared/agent-session/conversation-context/agent-session-agent-switch'
import {
  createStructuredAgentSessionOperationId,
  structuredAgentSessionPayloadFingerprint
} from '../../../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import {
  agentSessionRefusalFailure,
  agentSessionThrownFailure
} from '../../../../../shared/agent-session/failures/agent-session-write-failure'
import { agentSessionRefusalCauseParts } from '../../../../../shared/agent-session/failures/agent-session-refusal-notice'
import type { AgentSessionWireRefusal } from '../../../../../shared/agent-session/failures/agent-session-wire-refusals'
import { createNonSecureContextUuid as createBrowserUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import {
  agentSessionWriteFailureText,
  agentSessionWriteNoticeText
} from '@/components/native-chat/messages/notices/agent-session-write-notice-text'
import { callStructuredAgentSession } from './structured-agent-session-call'

export type StructuredAgentSessionAgentSwitchOutcome =
  | { kind: 'accepted'; result: AgentSessionAgentSwitchResult }
  | {
      kind: 'failed'
      text: string
      /** Refused only because a turn is running: Stop then switch. */ turnRunning?: true
    }

function agentSwitchRefusalText(refusal: AgentSessionWireRefusal, agent: string): string {
  // Switch-specific refusals (`optionRejected`) carry a user-facing host sentence; never mask them
  // behind the generic "The agent didn't accept this setting" notice.
  if (
    refusal.code === 'agent_session_operation_invalid' &&
    refusal.details?.reason === 'optionRejected' &&
    refusal.message?.trim()
  ) {
    return refusal.message.trim()
  }
  const failure = agentSessionRefusalFailure(refusal)
  const context = { agentName: structuredAgentLabel(agent) }
  const cause = agentSessionRefusalCauseParts(failure, context)
  return cause.length > 0
    ? agentSessionWriteNoticeText(cause)
    : agentSessionWriteFailureText(failure, 'option', context)
}

/** Continues the chat on another agent or account in place; the host writes the marker row. */
export async function switchStructuredAgentSessionAgent(
  target: RuntimeClientTarget,
  sessionId: string,
  fence: number,
  { agent, accountChoice, accountLabel }: AgentSessionAgentSwitchTarget
): Promise<StructuredAgentSessionAgentSwitchOutcome> {
  const method = 'agentSession.switchAgent'
  const fields = { agent, ...(accountChoice ? { accountChoice } : {}) }
  try {
    const result = await callStructuredAgentSession<
      AgentSessionMutationResult<AgentSessionAgentSwitchResult>
    >(target, method, {
      envelope: {
        sessionId,
        clientOperationId: createStructuredAgentSessionOperationId(createBrowserUuid),
        expectedRuntimeFence: fence,
        payloadFingerprint: structuredAgentSessionPayloadFingerprint({ method, sessionId, fields })
      },
      target: { ...fields, ...(accountChoice && accountLabel ? { accountLabel } : {}) }
    })
    return result.ok
      ? { kind: 'accepted', result: result.value }
      : {
          kind: 'failed',
          text: agentSwitchRefusalText(result.refusal, agent),
          ...(result.refusal.code === 'agent_session_operation_invalid' &&
          result.refusal.details?.reason === 'turnActive'
            ? { turnRunning: true as const }
            : {})
        }
  } catch (error) {
    const failure = agentSessionThrownFailure(
      error,
      error instanceof RuntimeRpcCallError ? error.code : undefined
    )
    return {
      kind: 'failed',
      text: agentSessionWriteFailureText(failure, 'option', {
        agentName: structuredAgentLabel(agent)
      })
    }
  }
}
