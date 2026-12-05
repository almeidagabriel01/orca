import { useEffect, useState } from 'react'
import { NINE_ROUTER_BASE_URL } from '../../../../../../shared/nine-router/nine-router-contract'

/** True/false once 127.0.0.1:20128 answers (or not); null while the first probe runs. Never sends the key. */
export function useNineRouterReachable(): boolean | null {
  const [reachable, setReachable] = useState<boolean | null>(null)
  useEffect(() => {
    let live = true
    const probe = (): void => {
      const abort = new AbortController()
      const timer = setTimeout(() => abort.abort(), 2500)
      fetch(NINE_ROUTER_BASE_URL, { mode: 'no-cors', signal: abort.signal })
        .then(
          () => true,
          () => false
        )
        .then((ok) => live && setReachable(ok))
        .finally(() => clearTimeout(timer))
    }
    probe()
    const id = setInterval(probe, 15_000)
    return () => {
      live = false
      clearInterval(id)
    }
  }, [])
  return reachable
}
