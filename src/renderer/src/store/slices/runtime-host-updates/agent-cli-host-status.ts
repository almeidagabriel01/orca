export type AgentCliHostStatus = {
  state: 'checked' | 'checking' | 'offline' | 'unknown'
  checkedAt?: number
  error?: string
}

type HostStatusState = { hostStatus: Record<string, AgentCliHostStatus> }

export const selectAgentCliHostStatuses = (state: HostStatusState) => state.hostStatus

/** The state with `status` merged over the host's; the same state when nothing changed. */
export function mergeAgentCliHostStatus<S extends HostStatusState>(
  state: S,
  key: string,
  status: AgentCliHostStatus
): S | { hostStatus: Record<string, AgentCliHostStatus> } {
  const previous = state.hostStatus[key]
  const next = { ...previous, ...status }
  if (
    previous &&
    previous.state === next.state &&
    previous.checkedAt === next.checkedAt &&
    previous.error === next.error
  ) {
    return state
  }
  return { hostStatus: { ...state.hostStatus, [key]: next } }
}
