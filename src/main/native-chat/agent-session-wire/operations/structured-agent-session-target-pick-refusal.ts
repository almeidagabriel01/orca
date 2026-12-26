import type { StructuredAgentSessionTargetSelection } from '../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { refuse } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { tuiAgentDisplayName } from '../../../../shared/agent-launch/catalog/tui-agent-display-names'
import { agentSessionFailureFact } from '../../../../shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureSentence } from '../../../../shared/agent-session/failures/agent-session-failure-words'
import type { StructuredAgentSessionMutationContext } from './structured-agent-session-mutation-context'
import {
  providerDisplayName,
  queuedPickApprovalRefusal
} from './structured-agent-session-provider-handoff'
import { hostSupportsTargetAgent } from './structured-agent-session-provider-switch-commit'
import { agentSwitchAccountProblem } from './structured-agent-session-switch-account-problem'

export async function refuseUnsupportedTargetPick(
  deps: Pick<
    StructuredAgentSessionMutationContext['deps'],
    'agents' | 'adapter' | 'launchAccountHome'
  >,
  record: NonNullable<
    ReturnType<StructuredAgentSessionMutationContext['deps']['store']['getRecord']>
  >,
  target: StructuredAgentSessionTargetSelection
) {
  const targetAgentId = target.agent
  const approvalRefusal = queuedPickApprovalRefusal(targetAgentId, record)
  if (approvalRefusal) {
    return refuse(
      'agent_session_operation_invalid',
      { reason: 'pickDropsApprovals' },
      approvalRefusal
    )
  }
  if (!hostSupportsTargetAgent(deps, record, targetAgentId)) {
    const agent = isTuiAgent(record.provider) ? record.provider : undefined
    const targetAgent = isTuiAgent(targetAgentId) ? targetAgentId : undefined
    const agentName = tuiAgentDisplayName(record.provider) ?? providerDisplayName(record.provider)
    return refuse(
      'agent_session_operation_invalid',
      {
        reason: 'pickUnavailable',
        ...(agent ? { agent } : {}),
        ...(targetAgent ? { targetAgent } : {})
      },
      agentSessionFailureSentence(
        agentSessionFailureFact('agentSwitchFailed', {
          agentSwitch: { toAgent: targetAgentId, cause: 'unavailable' }
        }),
        'rejection',
        { agentName }
      )
    )
  }
  const accountProblem = target.accountChoice
    ? await agentSwitchAccountProblem(
        record,
        targetAgentId,
        target.accountChoice,
        deps.launchAccountHome
      )
    : null
  return accountProblem
    ? refuse('agent_session_operation_invalid', { reason: 'optionRejected' }, accountProblem)
    : null
}
