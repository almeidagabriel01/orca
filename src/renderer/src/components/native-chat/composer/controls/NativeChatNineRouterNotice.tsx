import { useEffect, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { NINE_ROUTER_BASE_URL } from '../../../../../../shared/nine-router/nine-router-contract'

/** True/false once 127.0.0.1:20128 answers (or not); null while the first probe runs. Never sends the key. */
function useNineRouterReachable(): boolean | null {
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

/** Shown in place of the model picker while the chat runs on 9router, which picks model and account. */
export function NativeChatNineRouterNotice(): React.JSX.Element {
  const t = useTranslate()
  const reachable = useNineRouterReachable()
  return reachable === false ? (
    <span
      role="alert"
      className="flex min-w-0 items-center gap-1 truncate text-xs text-destructive"
      title={t(
        'components.native-chat.nineRouter.unreachableHint',
        'Open the tunnel to the VPS (port 20128); see docs/nine-router-tunnel.md.'
      )}
    >
      <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
      <span className="truncate">
        {t(
          'components.native-chat.nineRouter.unreachable',
          '9router unreachable on 127.0.0.1:20128'
        )}
      </span>
    </span>
  ) : (
    <span className="truncate px-1.5 text-xs text-muted-foreground">
      {t('components.native-chat.nineRouter.label', 'Model and account via 9router')}
    </span>
  )
}
