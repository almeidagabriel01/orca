import type { StructuredAgentSessionHostDeps } from '../host/structured-agent-session-host-types'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { structuredAgentSessionImmediatePermission } from './structured-agent-session-launch-permission'

/** What a chat's next launch runs with: its immediate permission mode and the account it runs on,
 *  so a picker shows the project default it falls back to. */
export function structuredAgentSessionLaunchFields(
  deps: Parameters<typeof structuredAgentSessionImmediatePermission>[0] &
    Pick<StructuredAgentSessionHostDeps, 'launchAccountChoice'>,
  record:
    | (Parameters<typeof structuredAgentSessionImmediatePermission>[1] &
        Pick<AgentSessionRecord, 'accountChoice' | 'location'>)
    | null
    | undefined
) {
  if (!record) {
    return {}
  }
  const permissionMode = structuredAgentSessionImmediatePermission(deps, record)
  const accountChoice = deps.launchAccountChoice?.(record) ?? record.accountChoice
  return {
    ...(permissionMode ? { permissionMode } : {}),
    ...(accountChoice ? { accountChoice } : {})
  }
}
