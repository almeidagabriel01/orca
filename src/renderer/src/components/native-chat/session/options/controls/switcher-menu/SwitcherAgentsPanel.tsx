import { Fragment } from 'react'
import { Check, ChevronRight, CircleAlert, Info, Lock, type LucideIcon } from 'lucide-react'
import { NineRouterIcon } from '@/components/agent/icons/NineRouterIcon'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { NativeChatComposerAccount } from '../../../../composer/controls/use-native-chat-composer-account'
import { SWITCHER_ROW_CLASS, SwitcherAccountRow } from './SwitcherAccountRow'
import { SwitcherAgentIcon } from './SwitcherAgentIcon'
import { repeatedAccountNames } from './switcher-account-search'
import { useRevealCurrent } from './use-reveal-current'

export type SwitcherAgent = {
  agent: string
  label: string
  disabledReason?: string
  icon?: React.ReactNode
  /** A custom chat agent: it has no accounts, so whether the chat uses it is all its row says. */
  custom?: { checked: boolean }
}

/** Every agent by name, the open one over its accounts. In one column the names sit in a strip. */
export function SwitcherAgentsPanel({
  agents,
  open,
  account,
  loading = 0,
  onOpen,
  onNotePick,
  onClose
}: {
  agents: readonly SwitcherAgent[]
  open: string
  account: NativeChatComposerAccount
  /** Agents still being listed. */
  loading?: number
  onOpen: (agent: string) => void
  onNotePick: () => void
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const hostAccount = t('components.native-chat.agentSwitch.hostAccount', 'Host account')
  const strip = useRevealCurrent(open, agents.length)
  const agentButton = (item: SwitcherAgent) => ({
    type: 'button' as const,
    'aria-disabled': item.disabledReason ? true : undefined,
    'aria-description': item.disabledReason,
    title: item.disabledReason,
    tabIndex: item.agent === open ? 0 : -1,
    // Keep focus, and typing, in the search.
    onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
    onClick: () => !item.disabledReason && item.agent !== open && onOpen(item.agent)
  })
  // 9router is saved as a Claude account, but it is a provider: it sits beside Claude, not inside.
  const claude = agents.find((item) => item.agent === 'claude')
  const claudeView = claude ? account.view('claude') : null
  const router = claudeView?.rows.find((row) => row.nineRouter)
  // Claude's own account is 9router, whether or not the next message goes to Claude.
  const claudeRouted = router !== undefined && router.value === claudeView?.value
  const routed = claudeRouted && account.selectedAgent === 'claude'
  const routerOff =
    !claudeView?.choosable ||
    router?.disabled ||
    account.switching ||
    Boolean(claude?.disabledReason)
  // A locked choice says why: the lock note sits under Claude, which may be closed.
  const routerReason =
    claude?.disabledReason ?? (routerOff && !routed ? (claudeView?.notice ?? undefined) : undefined)
  const routerButton = router && {
    type: 'button' as const,
    'aria-pressed': routed,
    'aria-disabled': routerOff || undefined,
    'aria-description': routerReason,
    title: routerReason,
    tabIndex: routed ? 0 : -1,
    onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
    onClick: () => {
      if (routerOff) {
        return
      }
      onNotePick()
      // Its models are Claude's.
      if (open !== 'claude') {
        onOpen('claude')
      }
      account.pick('claude', router, onClose)
    }
  }
  return (
    <div
      data-switcher-panel="agents"
      role="group"
      aria-label={t('agentPicker.agents', 'Agents')}
      className="scrollbar-sleek shrink-0 border-border bg-foreground/[0.035] p-1.5 @max-lg:border-b @lg:w-72 @lg:overflow-y-auto @lg:border-r"
    >
      <div
        ref={strip}
        data-switcher-line=""
        className="-mx-1.5 -mt-1.5 flex scrollbar-none gap-0.5 overflow-x-auto p-1.5 @lg:hidden"
      >
        {agents.map((item) => (
          <Fragment key={item.agent}>
            <button
              {...agentButton(item)}
              aria-pressed={item.agent === open}
              data-switcher-current={item.agent === open || undefined}
              className={cn(
                SWITCHER_ROW_CLASS,
                'flex h-7 shrink-0 items-center gap-1.5 px-2',
                item.agent === open
                  ? 'bg-foreground/9 font-medium'
                  : 'text-muted-foreground hover:bg-foreground/6',
                item.disabledReason && 'cursor-not-allowed opacity-50'
              )}
            >
              {item.icon ?? <SwitcherAgentIcon agent={item.agent} size={15} />}
              {item.label}
              {item.custom?.checked ? <Check className="size-3.5" aria-hidden /> : null}
            </button>
            {item === claude && routerButton ? (
              <button
                {...routerButton}
                className={cn(
                  SWITCHER_ROW_CLASS,
                  'flex h-7 shrink-0 items-center gap-1.5 px-2 text-muted-foreground',
                  routerOff ? 'cursor-default' : 'hover:bg-foreground/6',
                  routerOff && !routed && 'opacity-50'
                )}
              >
                <NineRouterIcon size={15} />
                {router.label}
                {routed ? <Check className="size-3.5" aria-hidden /> : null}
              </button>
            ) : null}
          </Fragment>
        ))}
      </div>
      {agents.map((item, index) => {
        const isOpen = item.agent === open
        const label =
          isOpen || item.custom || (claudeRouted && item === claude)
            ? null
            : account.view(item.agent).label
        return (
          <Fragment key={item.agent}>
            <div
              className={cn(
                'border-border',
                isOpen && index > 0 && '@lg:mt-1.5 @lg:border-t @lg:pt-1.5',
                isOpen &&
                  (index < agents.length - 1 || (item === claude && router)) &&
                  '@lg:mb-1.5 @lg:border-b @lg:pb-1.5'
              )}
            >
              <button
                {...agentButton(item)}
                aria-expanded={isOpen}
                data-switcher-row=""
                className={cn(
                  SWITCHER_ROW_CLASS,
                  'flex h-8.5 w-full items-center gap-2 px-2 @max-lg:hidden',
                  isOpen
                    ? 'cursor-default'
                    : item.disabledReason
                      ? 'cursor-not-allowed opacity-50'
                      : 'cursor-pointer hover:bg-foreground/6'
                )}
              >
                <span className="flex w-5 shrink-0 justify-center">
                  {item.icon ?? <SwitcherAgentIcon agent={item.agent} size={16} />}
                </span>
                <span className={cn('max-w-[70%] shrink-0 truncate', isOpen && 'font-semibold')}>
                  {item.label}
                </span>
                {item.custom?.checked ? (
                  <Check className="ml-auto size-3.5 shrink-0" aria-hidden />
                ) : isOpen ? null : (
                  <>
                    <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground">
                      {label === hostAccount ? null : label}
                    </span>
                    <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  </>
                )}
              </button>
              {isOpen && !item.custom ? (
                <SwitcherAccounts
                  agent={item.agent}
                  label={item.label}
                  {...{ account, onNotePick, onClose }}
                />
              ) : null}
            </div>
            {item === claude && routerButton ? (
              <button
                {...routerButton}
                data-switcher-row=""
                className={cn(
                  SWITCHER_ROW_CLASS,
                  'flex h-8.5 w-full items-center gap-2 px-2 @max-lg:hidden',
                  routed && 'bg-foreground/9',
                  routerOff ? 'cursor-default' : 'cursor-pointer',
                  !routerOff && !routed && 'hover:bg-foreground/6',
                  routerOff && !routed && 'opacity-50'
                )}
              >
                <span className="flex w-5 shrink-0 justify-center">
                  <NineRouterIcon size={16} />
                </span>
                <span className={cn('min-w-0 flex-1 truncate', routed && 'font-medium')}>
                  {router.label}
                </span>
                {routed ? <Check className="size-3.5 shrink-0" aria-hidden /> : null}
              </button>
            ) : null}
          </Fragment>
        )
      })}
      {Array.from({ length: loading }, (_, index) => (
        <div key={index} aria-hidden className="flex h-8.5 items-center gap-2 px-2">
          <div className="palette-skeleton-static size-4 rounded-sm" />
          <div className="palette-skeleton-static h-2.5 w-24 rounded-sm" />
        </div>
      ))}
    </div>
  )
}

function SwitcherAccounts({
  agent,
  label,
  account,
  onNotePick,
  onClose
}: {
  agent: string
  label: string
  account: NativeChatComposerAccount
  onNotePick: () => void
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const view = account.view(agent)
  const rows = view.rows.filter((row) => !row.nineRouter)
  const repeated = repeatedAccountNames(view.rows)
  return (
    <div data-native-chat-accounts={agent}>
      {view.read === 'loading' ? (
        <div role="status" className="py-1.5 pr-2 pl-9">
          <span className="sr-only">
            {t('components.native-chat.account.loading', 'Loading accounts…')}
          </span>
          {['w-28', 'w-20'].map((width) => (
            <div key={width} aria-hidden className="flex h-8 items-center">
              <div className={cn('palette-skeleton-static h-2.5 rounded-sm', width)} />
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? null : (
        <div
          role="radiogroup"
          aria-label={`${label}, ${t('components.native-chat.account.title', 'Account')}`}
          aria-busy={account.switching || undefined}
          className="grid grid-cols-[1.75rem_minmax(0,1fr)_minmax(2.125rem,auto)] gap-x-2"
        >
          {rows.map((row) => (
            <SwitcherAccountRow
              key={row.value}
              row={row}
              {...(repeated.has(row.label) && row.detail ? { detail: row.detail } : {})}
              current={agent === account.selectedAgent && row.value === view.value}
              choosable={view.choosable}
              switching={account.switching}
              onPick={() => {
                onNotePick()
                account.pick(agent, row, onClose)
              }}
            />
          ))}
        </div>
      )}
      {view.read === 'failed' ? (
        <SwitcherNote icon={CircleAlert}>
          <span className="flex items-start justify-between gap-2">
            {t('components.native-chat.account.loadFailed', "Couldn't load the accounts.")}
            <span className="text-foreground">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="-my-1"
                onClick={account.retry}
              >
                {t('common.retry', 'Retry')}
              </Button>
            </span>
          </span>
        </SwitcherNote>
      ) : null}
      {view.notice ? (
        <SwitcherNote icon={view.locked ? Lock : Info}>{view.notice}</SwitcherNote>
      ) : null}
    </div>
  )
}

function SwitcherNote({
  icon: Icon,
  children
}: {
  icon: LucideIcon
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div role="status" className="flex gap-1.5 pt-1.5 pr-2 pb-1 pl-9 text-xs text-muted-foreground">
      <Icon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}
