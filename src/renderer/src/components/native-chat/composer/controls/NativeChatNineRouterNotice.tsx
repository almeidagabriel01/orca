import { TriangleAlert } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useNineRouterReachable } from './use-nine-router-reachable'

/** Warns beside the model menu while the chat runs on a 9router that doesn't answer. */
export function NativeChatNineRouterNotice(): React.JSX.Element | null {
  return useNineRouterReachable() === false ? <NativeChatNineRouterUnreachable /> : null
}

export function NativeChatNineRouterUnreachable(): React.JSX.Element {
  const t = useTranslate()
  return (
    <span
      role="alert"
      className="flex min-w-0 items-center gap-1 truncate text-xs text-destructive"
      title={t(
        'components.native-chat.nineRouter.unreachableHint',
        'Open the tunnel to the VPS (port 20128); see docs/nine-router-tunnel.md.'
      )}
    >
      <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
      <span className="truncate" data-composer-label>
        {t(
          'components.native-chat.nineRouter.unreachable',
          '9router unreachable on 127.0.0.1:20128'
        )}
      </span>
    </span>
  )
}
