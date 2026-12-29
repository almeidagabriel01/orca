import { useEffect, useState } from 'react'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { NINE_ROUTER_BASE_URL } from '#shared/nine-router/nine-router-contract'

/** True/false once 127.0.0.1:20128 answers (or not); null while the first probe runs. Never sends the key. */
export function useNineRouterReachable(): boolean | null {
  const [reachable, setReachable] = useState<boolean | null>(null)
  useEffect(() => {
    let live = true
    const probe = (): void => {
      void fetch(`${NINE_ROUTER_BASE_URL}/api/health`, {
        mode: 'no-cors',
        signal: AbortSignal.timeout(10_000)
      })
        .then(
          () => true,
          () => false
        )
        .then((ok) => live && setReachable(ok))
    }
    // Probes now and every 15 s, paused while the window is hidden.
    const stop = installWindowVisibilityInterval({ run: probe, intervalMs: 15_000 })
    return () => {
      live = false
      stop()
    }
  }, [])
  return reachable
}
