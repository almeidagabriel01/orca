// The fork's fields mixed into the session record, in one import so the record file keeps its line budget.
import type { AgentSessionCloudRun } from '../../../agent-launch/cloud/cloud-run-contract'
import type { AgentSessionSwitchFields } from '../../conversation-context/agent-session-agent-switch'
import type { AgentSessionContinuation } from './agent-session-continued-to'
import type { AgentSessionProviderSwitchFields } from '../provider-switch/agent-session-provider-switch'

export { isAgentSessionSwitchFields as isForkRecordFields } from '../../conversation-context/agent-session-agent-switch'
export type ForkRecordFields = AgentSessionSwitchFields &
  AgentSessionContinuation &
  AgentSessionProviderSwitchFields & {
    /** Only a cloud chat has one; without it nothing may read or answer the session. */
    cloudRun?: AgentSessionCloudRun
  }
