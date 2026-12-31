import type { UsageLimitContinueDeps } from './structured-agent-session-usage-limit-continue-deps'
import type { AgentSessionRecordStore } from '../../../runtime/agent-session/records/agent-session-record-store'

export type AttributionHost = Pick<
  UsageLimitContinueDeps['host'],
  'launchAccountHome' | 'launchAccountChoice' | 'usageLimitAutoContinue' | 'adapter'
> & { store: Pick<AgentSessionRecordStore, 'getRecord'> }
