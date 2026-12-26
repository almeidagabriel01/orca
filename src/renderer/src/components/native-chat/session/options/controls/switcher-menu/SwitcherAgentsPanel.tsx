import { ChevronRight, CircleAlert, Info, Lock, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { NativeChatComposerAccount } from '../../../../composer/controls/use-native-chat-composer-account'
import { SWITCHER_ROW_CLASS, SwitcherAccountRow } from './SwitcherAccountRow'
import { SwitcherAgentIcon } from './SwitcherAgentIcon'
import { repeatedAccountNames } from './switcher-account-search'
import { useRevealCurrent } from './use-reveal-current'

export type SwitcherAgent = { agent: string; label: string; disabledReason?: string }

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
          <button
            key={item.agent}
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
            <SwitcherAgentIcon agent={item.agent} size={15} />
            {item.label}
          </button>
        ))}
      </div>
      {agents.map((item, index) => {
        const isOpen = item.agent === open
        const label = isOpen ? null : account.view(item.agent).label
        return (
          <div
            key={item.agent}
            className={cn(
              'border-border',
              isOpen && index > 0 && '@lg:mt-1.5 @lg:border-t @lg:pt-1.5',
              isOpen && index < agents.length - 1 && '@lg:mb-1.5 @lg:border-b @lg:pb-1.5'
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
                <SwitcherAgentIcon agent={item.agent} size={16} />
              </span>
              <span className={cn('max-w-[70%] shrink-0 truncate', isOpen && 'font-semibold')}>
                {item.label}
              </span>
              {isOpen ? null : (
                <>
                  <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground">
                    {label === hostAccount ? null : label}
                  </span>
                  <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                </>
              )}
            </button>
            {isOpen ? (
              <SwitcherAccounts
                agent={item.agent}
                label={item.label}
                {...{ account, onNotePick, onClose }}
              />
            ) : null}
          </div>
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
      ) : (
        <div
          role="radiogroup"
          aria-label={`${label}, ${t('components.native-chat.account.title', 'Account')}`}
          aria-busy={account.switching || undefined}
          className="grid grid-cols-[1.75rem_minmax(0,1fr)_minmax(2.125rem,auto)] gap-x-2"
        >
          {view.rows.map((row) => (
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
