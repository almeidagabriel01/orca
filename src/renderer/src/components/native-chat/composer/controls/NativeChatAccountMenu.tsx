import { Fragment, useState } from 'react'
import { ArrowLeftRight, Check, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { NineRouterIcon } from '@/components/agent/icons/NineRouterIcon'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useNativeChatOrcaStopView } from '../../messages/notices/native-chat-orca-stop-context'
import { isTuiAgent } from '#shared/agent-launch/catalog/tui-agent-config'
import { normalizeUsagePercentageDisplay } from '#shared/agent-usage/display/usage-percentage-display'
import { formatUsageLimitResetClock } from '#shared/agent-session/failures/agent-session-usage-limit'
import type { RateLimitState } from '#shared/agent-usage/rate-limits/rate-limit-types'
import type { ProviderAccountsSnapshot } from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import { AccountDefaultBadge } from '@/components/status-bar/accounts/AccountSwitchRowItem'
import { accountMenuModel } from './native-chat-agent-switch-rows'
import type { AntigravitySwitchAccount } from './native-chat-agent-switch-account-rows'
import { useHostChatAccounts } from './use-host-chat-accounts'
import { useNativeChatAccountPick } from './use-native-chat-account-pick'
import type {
  NativeChatAccountControl,
  NativeChatAccountSwitch
} from '../../session/options/structured/use-structured-chat-account'

type AccountMenuProps = {
  control: NativeChatAccountControl
  accountSwitch: NativeChatAccountSwitch
  /** The card's main action, filled. */
  prominent?: boolean
  /** Shown when there is no other account to move to. */
  fallback?: React.ReactNode
}

/** A usage-limit card's action: moves the chat to another account of its agent. */
export function NativeChatAccountMenu(props: AccountMenuProps): React.JSX.Element | null {
  const target = props.control.target
  const agent = props.accountSwitch.agent
  const host = useHostChatAccounts(target, [agent])
  // Set only where a usage-limit row provides it.
  const stop = useNativeChatOrcaStopView()
  const auto = stop.usageLimitTurnItemId === null ? null : stop.usageLimitAutoContinue
  return (
    <NativeChatAccountMenuView
      {...props}
      accountLabels={host.accountLabels}
      antigravityAccounts={host.antigravityAccounts}
      onSelectAntigravity={host.selectAntigravity}
      accounts={host.accounts}
      usage={host.usage}
      autoContinueAt={auto?.kind === 'scheduled' ? auto.resetsAt : null}
      onOpen={host.refresh}
    />
  )
}

/** The menu over the host's accounts and readings as loaded; each is null until it loads. */
export function NativeChatAccountMenuView({
  control,
  accountSwitch,
  prominent = false,
  fallback = null,
  accounts,
  usage,
  autoContinueAt,
  onOpen,
  accountLabels,
  antigravityAccounts,
  onSelectAntigravity
}: AccountMenuProps & {
  accounts: ProviderAccountsSnapshot | null
  usage: RateLimitState | null
  /** When Orca continues this usage-limited chat by itself; a switch cancels it. */
  autoContinueAt: number | null
  onOpen?: () => void
  /** What other agents' host accounts are called (Antigravity, OpenCode, Devin). */
  accountLabels?: Partial<Record<string, string>>
  /** The host's saved Antigravity accounts while its chats run on agy's login. */
  antigravityAccounts?: readonly AntigravitySwitchAccount[]
  /** Selects one on the host, which every agy chat follows; false when the host refused. */
  onSelectAntigravity?: (accountId: string) => Promise<boolean>
}): React.JSX.Element | null {
  const t = useTranslate()
  const locale = useIntlLocale()
  const display = normalizeUsagePercentageDisplay(useAppStoreKey('usagePercentageDisplay'))
  // Read when the menu opens, so readings whose window has since reset stop counting.
  const [now, setNow] = useState(Date.now)
  const { agent, busy } = accountSwitch
  const model = accountMenuModel({
    agent,
    choice: control.choice,
    accounts,
    usage,
    display,
    now,
    locale,
    t,
    ...(accountLabels ? { accountLabels } : {}),
    ...(antigravityAccounts ? { antigravityAccounts } : {})
  })
  const { rows, value } = model
  const title = t('components.native-chat.account.title', 'Account')
  const picker = useNativeChatAccountPick(onSelectAntigravity)

  // One account and nothing else to pick: the action has nothing to do.
  if (rows.length < 2 || control.lock) {
    return <>{fallback}</>
  }
  const trigger = (
    <Button
      type="button"
      variant={prominent ? 'default' : 'outline'}
      size="xs"
      // A label that doesn't fit a narrow card wraps rather than truncating.
      className="h-auto min-h-6 whitespace-normal text-left"
      aria-disabled={picker.switching || undefined}
      aria-busy={picker.switching || undefined}
    >
      {picker.switching ? <Loader2 className="animate-spin" /> : <ArrowLeftRight />}
      {t('components.native-chat.usageLimitActions.switchAccount', 'Switch account')}
    </Button>
  )

  return (
    <>
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) {
            setNow(Date.now())
            onOpen?.()
          }
        }}
      >
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top" collisionPadding={8} className="w-80">
          <DropdownMenuLabel>{title}</DropdownMenuLabel>
          {busy ? (
            <p className="px-2.5 pb-1.5 text-xs text-muted-foreground">
              {t(
                'components.native-chat.agentSwitch.busyHint',
                'The agent is responding. Picking an account stops the turn first.'
              )}
            </p>
          ) : null}
          <DropdownMenuRadioGroup aria-label={title} value={value}>
            {rows.map((row, index) => {
              const previous = rows[index - 1]
              return (
                <Fragment key={row.value}>
                  {previous && previous.group !== row.group ? <DropdownMenuSeparator /> : null}
                  {!previous && !row.nineRouter ? (
                    <DropdownMenuLabel>
                      <span className="flex items-center gap-2">
                        <AgentIcon agent={isTuiAgent(row.agent) ? row.agent : null} size={14} />
                        {structuredAgentLabel(row.agent)}
                      </span>
                    </DropdownMenuLabel>
                  ) : null}
                  {row.nineRouter ? (
                    // A provider of its own, so it lines up with the agent's heading, not its accounts.
                    <DropdownMenuItem
                      role="menuitemradio"
                      aria-checked={row.value === value}
                      disabled={row.disabled}
                      onSelect={() => picker.pick({ row, value, accountSwitch })}
                    >
                      <NineRouterIcon size={14} />
                      <span className="min-w-0 flex-1 truncate">{row.label}</span>
                      {row.value === value ? <Check className="size-3.5" aria-hidden /> : null}
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuRadioItem
                      value={row.value}
                      disabled={row.disabled}
                      onSelect={() => picker.pick({ row, value, accountSwitch })}
                    >
                      <span className="min-w-0 flex-1 py-0.5">
                        <span className="flex items-baseline gap-3">
                          <span className="flex min-w-0 flex-1 items-center gap-1.5">
                            <span className="truncate">{row.label}</span>
                            {row.isDefault ? <AccountDefaultBadge /> : null}
                          </span>
                          {row.usage && !row.description ? (
                            <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">
                              {row.usage.text}
                            </span>
                          ) : null}
                        </span>
                        {row.description ? (
                          <span className="flex items-start gap-3 text-xs font-normal text-muted-foreground">
                            <span className="min-w-0 flex-1 truncate">{row.description}</span>
                            {row.usage ? (
                              <span className="shrink-0 tabular-nums">{row.usage.text}</span>
                            ) : null}
                          </span>
                        ) : null}
                      </span>
                    </DropdownMenuRadioItem>
                  )}
                </Fragment>
              )
            })}
          </DropdownMenuRadioGroup>
          {autoContinueAt !== null ? (
            <>
              <DropdownMenuSeparator />
              <p className="px-2.5 pt-0.5 pb-1 text-xs text-muted-foreground">
                {t(
                  'components.native-chat.agentSwitch.cancelsAutoContinue',
                  'Switching cancels the automatic continue at {{time}}.',
                  // The clock wraps as one piece, so "10:43" and "PM" never split.
                  {
                    time: formatUsageLimitResetClock(autoContinueAt, now, locale).replace(
                      /\s/g,
                      '\u00a0'
                    )
                  }
                )}
              </p>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {picker.dialog}
    </>
  )
}
