import { TriangleAlert } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useNineRouterReachable } from './use-nine-router-reachable'

/** While the chat runs on 9router, which picks model and account: beside the model menu it only warns,
 *  and it stands in for the menu where the chat can't switch agents. */
export function NativeChatNineRouterNotice({
  besideMenu
}: {
  besideMenu: boolean
}): React.JSX.Element | null {
  const reachable = useNineRouterReachable()
  return besideMenu && reachable !== false ? null : (
    <NativeChatNineRouterNoticeView reachable={reachable} />
  )
}

export function NativeChatNineRouterNoticeView({
  reachable
}: {
  reachable: boolean | null
}): React.JSX.Element {
  const t = useTranslate()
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
      <span className="truncate" data-composer-label>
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
