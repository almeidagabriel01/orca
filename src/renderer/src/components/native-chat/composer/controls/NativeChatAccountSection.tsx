import { Check } from 'lucide-react'
import { AccountDefaultBadge } from '@/components/status-bar/accounts/AccountSwitchRowItem'
import { NineRouterIcon } from '@/components/agent/icons/NineRouterIcon'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { ComposerAccountView } from './native-chat-composer-account-view'
import type { SwitchRow } from './native-chat-agent-switch-rows'

/** An agent's accounts, over its models in the composer's menu. */
export function NativeChatAccountSection({
  view,
  picked,
  switching,
  onPick,
  onRetry
}: {
  view: ComposerAccountView
  /** This agent is the one the next message goes to, so its row is checked. */
  picked: boolean
  switching: boolean
  onPick: (row: SwitchRow) => void
  onRetry: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const title = t('components.native-chat.account.title', 'Account')
  return (
    <div
      role="group"
      aria-label={title}
      aria-busy={view.read === 'loading' || switching || undefined}
      data-native-chat-accounts=""
      className="shrink-0 border-b border-border p-1"
    >
      <div className="scrollbar-sleek max-h-50 overflow-y-auto">
        <div className="px-1.5 pt-0.5 pb-1 text-xs text-muted-foreground">{title}</div>
        {view.read === 'loading' ? (
          <div role="status" className="px-1.5 py-1 text-xs text-muted-foreground">
            {t('components.native-chat.account.loading', 'Loading accounts…')}
          </div>
        ) : null}
        {view.rows.map((row) => (
          <AccountRow
            key={row.value}
            row={row}
            current={picked && row.value === view.value}
            choosable={view.choosable}
            switching={switching}
            onPick={() => onPick(row)}
          />
        ))}
      </div>
      {view.read === 'failed' ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 px-1.5 text-xs text-muted-foreground"
        >
          {t('components.native-chat.account.loadFailed', "Couldn't load the accounts.")}
          <Button type="button" variant="ghost" size="xs" onClick={onRetry}>
            {t('common.retry', 'Retry')}
          </Button>
        </div>
      ) : null}
      {view.notice ? (
        <p className="px-1.5 pt-0.5 pb-1 text-xs text-muted-foreground">{view.notice}</p>
      ) : null}
    </div>
  )
}

function AccountRow({
  row,
  current,
  choosable,
  switching,
  onPick
}: {
  row: SwitchRow
  current: boolean
  choosable: boolean
  switching: boolean
  onPick: () => void
}): React.JSX.Element {
  // The section says it once for every Antigravity row.
  const description = row.agySelect ? undefined : row.description
  const content = (
    <>
      {/* Wrapped: a button pads itself for an icon that is its direct child. */}
      {row.nineRouter ? (
        <span className="flex shrink-0">
          <NineRouterIcon size={14} />
        </span>
      ) : null}
      <span className="max-w-[60%] shrink-0 truncate">{row.label}</span>
      {row.isDefault ? <AccountDefaultBadge /> : null}
      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={description}>
        {description}
      </span>
      {row.usage ? (
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {row.usage.text}
        </span>
      ) : null}
      {/* Reserve the check slot so picking an account cannot move its row. */}
      <span className="flex size-3.5 shrink-0 items-center justify-center">
        {current ? <Check className="size-3.5 text-muted-foreground" aria-hidden /> : null}
      </span>
    </>
  )
  const className = 'flex h-8 w-full items-center gap-1.5 rounded-md px-1.5 text-left text-sm'
  if (!choosable) {
    return (
      <div aria-current={current || undefined} className={className}>
        {content}
      </div>
    )
  }
  return (
    <Button
      type="button"
      variant="ghost-inset"
      aria-current={current || undefined}
      // Not `disabled`: the row keeps keyboard focus while it switches.
      aria-disabled={row.disabled || switching || undefined}
      className={cn(className, 'justify-start font-normal')}
      // Keep focus in search, as a model row does.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => !row.disabled && !switching && onPick()}
    >
      {content}
    </Button>
  )
}
