import { useEffect, useRef, useState } from 'react'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { readRuntimeHostResources, type RuntimeHostResourceResult } from './runtime-host-resources'

// Why split: a cold connect to a paired server can outlast the 5s a reply gets once it is up.
const RUNTIME_RESOURCE_CONNECT_TIMEOUT_MS = 15_000
const RUNTIME_RESOURCE_REPLY_TIMEOUT_MS = 5_000
/** Real attempts that must fail in a row before a server reads as unreachable. */
export const RUNTIME_RESOURCE_UNREACHABLE_AFTER = 2

type ResourceRead = 'opened' | 'timer' | 'manual'

function callDiagnosticsMemory(
  environmentId: string,
  read: ResourceRead,
  reuseFailure: boolean
): Promise<unknown> {
  return callRuntimeRpc<unknown>(
    { kind: 'environment', environmentId },
    'diagnostics.memory',
    { includeAgents: true },
    {
      timeoutMs: RUNTIME_RESOURCE_CONNECT_TIMEOUT_MS,
      responseTimeoutMs: RUNTIME_RESOURCE_REPLY_TIMEOUT_MS,
      reuseRecentCompatibilityFailure: reuseFailure,
      // A panel left open is no use of an idle WSL host.
      background: read === 'timer'
    }
  )
}

type State = { key: string | null; result: RuntimeHostResourceResult | null }

export function useRuntimeHostResources(
  open: boolean,
  environmentId: string | null,
  pollMs: number
): { result: RuntimeHostResourceResult | null; refresh: () => void } {
  const sessionKey = open ? environmentId : null
  // Why keyed and reset on cleanup: a reopened panel or another server never shows old samples.
  const [state, setState] = useState<State>({ key: null, result: null })
  const pollRef = useRef<(read: ResourceRead) => void>(() => {})

  // oxlint-disable-next-line react-doctor/effect-needs-cleanup -- cleanup clears the one timer, and `cancelled` stops a late answer restarting it.
  useEffect(() => {
    if (sessionKey === null) {
      return
    }
    let cancelled = false
    let inFlight = false
    let manualQueued = false
    let misses = 0
    let shownUnreachable = false
    const poll = (read: ResourceRead): void => {
      // Why: a slow server must not stack requests; a Refresh asked meanwhile runs once it answers.
      if (inFlight) {
        if (read === 'manual') {
          manualQueued = true
        }
        return
      }
      inFlight = true
      void readRuntimeHostResources(
        sessionKey,
        // Why: until this view has itself seen the server fail, a failure cached by another caller
        // (often a startup probe made before the connection was up) must not stand in for an attempt.
        (environmentId) =>
          callDiagnosticsMemory(environmentId, read, read !== 'manual' && shownUnreachable),
        () => !cancelled
      ).then((result) => {
        inFlight = false
        if (result === null || cancelled) {
          return
        }
        misses = result.status === 'unreachable' ? misses + 1 : 0
        // A server that needs an update stops being polled; Refresh still asks.
        if (result.status === 'update-required') {
          window.clearInterval(timer)
          timer = undefined
        } else if (timer === undefined) {
          timer = startTimer()
        }
        // Fewer misses than that keep what is shown: a sample, or the loading state.
        if (result.status !== 'unreachable' || misses >= RUNTIME_RESOURCE_UNREACHABLE_AFTER) {
          shownUnreachable = result.status === 'unreachable'
          setState((prev) =>
            prev.key === sessionKey &&
            prev.result?.status === result.status &&
            result.status !== 'sampled'
              ? prev
              : { key: sessionKey, result }
          )
        }
        if (manualQueued) {
          manualQueued = false
          poll('manual')
        }
      })
    }
    pollRef.current = poll
    poll('opened')
    const startTimer = () => window.setInterval(() => poll('timer'), pollMs)
    let timer: number | undefined = startTimer()
    return () => {
      cancelled = true
      pollRef.current = () => {}
      window.clearInterval(timer)
      setState({ key: null, result: null })
    }
  }, [sessionKey, pollMs])

  return {
    result: state.key === sessionKey && sessionKey !== null ? state.result : null,
    refresh: () => pollRef.current('manual')
  }
}
