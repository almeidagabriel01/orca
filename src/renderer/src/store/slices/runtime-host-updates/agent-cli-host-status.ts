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

export type AgentCliHostStatusSlice = {
  hostStatus: Record<string, AgentCliHostStatus>
  setAgentCliHostStatus: (key: string, status: AgentCliHostStatus) => void
}

/** The fork's per-host check status, written around each check of `agent-cli-updates`. */
export function createAgentCliHostStatus<S extends HostStatusState>(
  set: (update: (state: S) => S | Partial<HostStatusState>) => void,
  get: () => S,
  checks: Map<string, Map<string, Promise<void>>>,
  checkedAt: Map<string, Map<string, number>>
) {
  const write = (key: string, status: AgentCliHostStatus): void =>
    set((state) => mergeAgentCliHostStatus(state, key, status))
  const slice: AgentCliHostStatusSlice = {
    hostStatus: {},
    setAgentCliHostStatus: (key, status) => {
      if ((status.state === 'offline' || status.state === 'unknown') && checks.delete(key)) {
        checkedAt.delete(key)
      }
      write(key, status)
    }
  }
  return {
    write,
    slice,
    /** The host cannot answer now; an offline host stays offline. */
    unreachable: (key: string): void => {
      if (get().hostStatus[key]?.state !== 'offline') {
        write(key, { state: 'unknown' })
      }
    },
    /** A recent answer still holds: checked, unless a check is on its way. */
    cached: (key: string): void => {
      if (!checks.get(key)?.size) {
        write(key, { state: 'checked', error: undefined })
      }
    },
    /** Still asked (so rechecks apply), but a failure must not hold off the next ask for the interval. */
    failed: (key: string, error: unknown, scope: string): void => {
      checkedAt.get(key)?.set(scope, 0)
      write(key, {
        state: 'unknown',
        error: error instanceof Error ? error.message : String(error)
      })
    },
    forget: (keys: readonly string[]): void =>
      set((state) => ({
        hostStatus: Object.fromEntries(
          Object.entries(state.hostStatus).filter(([key]) => !keys.includes(key))
        )
      }))
  }
}
