import { Fragment, useMemo, useState } from 'react'
import { ArrowLeftRight, ChevronDown, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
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
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { NineRouterIcon } from '@/components/agent/icons/NineRouterIcon'
import { NINE_ROUTER_ACCOUNT_CHOICE } from '../../../../../../shared/nine-router/nine-router-contract'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import { useAppStore } from '@/store'
import { useAccountOwnerUsage } from '@/components/status-bar/usage/use-owner-usage-rate-limits'
import { useNativeChatOrcaStopView } from '../../messages/notices/native-chat-orca-stop-context'
import { isTuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent-config'
import { normalizeUsagePercentageDisplay } from '../../../../../../shared/agent-usage/display/usage-percentage-display'
import { formatUsageLimitResetClock } from '../../../../../../shared/agent-session/failures/agent-session-usage-limit'
import type { RateLimitState } from '../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { AccountOwner } from '@/runtime/provider-accounts/ownership/wsl-host-account-owner'
import {
  fetchProviderAccountsSnapshot,
  type ProviderAccountsSnapshot
} from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import {
  applyOwnerAccountsSnapshot,
  currentOwnerAccountsStream
} from '@/runtime/provider-accounts/observations/owner-accounts-stream'
import { useAgentCliPresence } from '@/components/settings/accounts/provider-not-installed'
import { AccountDefaultBadge } from '@/components/status-bar/accounts/AccountSwitchRowItem'
import { useHostProviderAccounts } from './host-claude-chat-accounts'
import { useHostAgentAccountLabels } from './host-agent-account-labels'
import { agentSwitchMenuModel, type SwitchRow } from './native-chat-agent-switch-rows'
import type { AntigravitySwitchAccount } from './native-chat-agent-switch-account-rows'
import { selectChatHostAntigravityAccount, switchToRow } from './native-chat-antigravity-select'
import type {
  NativeChatAccountControl,
  NativeChatAgentSwitch
} from '../../session/options/structured/use-structured-chat-account'

type AgentSwitchMenuProps = {
  control: NativeChatAccountControl
  agentSwitch: NativeChatAgentSwitch
  /** `pill` sits in the composer, `icon` in a tool row, `button` is a labeled action on a card. */
  variant: 'pill' | 'icon' | 'button'
  /** `button` only: the card's main action, filled. */
  prominent?: boolean
}

/** "Continue with": the started chat's agents and Claude accounts; a pick moves the chat in place. */
export function NativeChatAgentSwitchMenu(props: AgentSwitchMenuProps): React.JSX.Element {
  const target = props.control.target
  const [accountsRevision, setAccountsRevision] = useState(0)
  const hostAccounts = useHostProviderAccounts(target, accountsRevision)
  const owner = useMemo<AccountOwner>(() => ({ target, wslHostDistro: null }), [target])
  const ownerUsage = useAccountOwnerUsage(
    owner,
    useAppStore((state) => state.rateLimits)
  )
  const fetchInactiveClaudeUsage = useAppStore((state) => state.fetchInactiveClaudeAccountUsage)
  const fetchInactiveCodexUsage = useAppStore((state) => state.fetchInactiveCodexAccountUsage)
  // Set only where a usage-limit row provides it; the composer has no schedule to name.
  const stop = useNativeChatOrcaStopView()
  const auto = stop.usageLimitTurnItemId === null ? null : stop.usageLimitAutoContinue
  const presence = useAgentCliPresence(target)
  const hostAgents = useHostAgentAccountLabels(target, props.agentSwitch.agents)
  return (
    <NativeChatAgentSwitchMenuView
      {...props}
      accountLabels={hostAgents.labels}
      antigravityAccounts={hostAgents.antigravityAccounts}
      onSelectAntigravity={(id) =>
        selectChatHostAntigravityAccount(target, hostAgents.antigravity, id)
      }
      installed={(agent) => (isTuiAgent(agent) ? presence.installed(agent) : null)}
      accounts={ownerUsage.accounts ?? hostAccounts}
      usage={ownerUsage.rateLimits}
      autoContinueAt={auto?.kind === 'scheduled' ? auto.resetsAt : null}
      // A remote host streams its readings; this device reads its other accounts on demand.
      onOpen={() => {
        if (target.kind === 'local') {
          setAccountsRevision((revision) => revision + 1)
          void fetchInactiveClaudeUsage()
          void fetchInactiveCodexUsage()
        } else {
          const stream = currentOwnerAccountsStream(target.environmentId)
          void fetchProviderAccountsSnapshot(target)
            .then((snapshot) => applyOwnerAccountsSnapshot(target.environmentId, snapshot, stream))
            .catch((error: unknown) =>
              console.warn('[native-chat] Provider accounts unavailable', error)
            )
        }
      }}
    />
  )
}

/** The menu over the host's accounts and readings as loaded; each is null until it loads. */
export function NativeChatAgentSwitchMenuView({
  control,
  agentSwitch,
  variant,
  prominent = false,
  accounts,
  usage,
  autoContinueAt,
  onOpen,
  installed,
  accountLabels,
  antigravityAccounts,
  onSelectAntigravity
}: AgentSwitchMenuProps & {
  accounts: ProviderAccountsSnapshot | null
  usage: RateLimitState | null
  /** When Orca continues this usage-limited chat by itself; a switch cancels it. */
  autoContinueAt: number | null
  onOpen?: () => void
  /** The host's CLI inventory; agents it lacks stay behind "Show all providers". */
  installed?: (agent: string) => boolean | null
  /** What other agents' host accounts are called (Antigravity, OpenCode, Devin). */
  accountLabels?: Partial<Record<string, string>>
  /** The host's saved Antigravity accounts while its chats run on agy's login. */
  antigravityAccounts?: readonly AntigravitySwitchAccount[]
  /** Selects one on the host, which every agy chat follows; false when the host refused. */
  onSelectAntigravity?: (accountId: string) => Promise<boolean>
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const display = normalizeUsagePercentageDisplay(
    useAppStore((state) => state.usagePercentageDisplay)
  )
  const [confirming, setConfirming] = useState<SwitchRow | null>(null)
  // The host refused because a turn is running, which this client hadn't seen yet.
  const [refused, setRefused] = useState(false)
  const [switching, setSwitching] = useState(false)
  // Read when the menu opens, so readings whose window has since reset stop counting.
  const [now, setNow] = useState(Date.now)
  const [showAll, setShowAll] = useState(false)
  const { agent, busy } = agentSwitch
  const model = agentSwitchMenuModel({
    agent,
    agents: agentSwitch.agents,
    choice: control.choice,
    accounts,
    usage,
    display,
    now,
    locale,
    t,
    installed,
    showAll,
    ...(accountLabels ? { accountLabels } : {}),
    ...(antigravityAccounts ? { antigravityAccounts } : {})
  })
  const { hiddenCount, value, currentLabel } = model
  // A new chat can't pin a Codex account at create; only the host's selected one opens.
  const rows = agentSwitch.unstarted
    ? model.rows.map((row) =>
        row.agent === 'codex' && row.target.accountChoice && !row.isDefault
          ? { ...row, disabled: true }
          : row
      )
    : model.rows
  const title = t('components.native-chat.agentSwitch.title', 'Continue with')
  const actionLabel = t(
    'components.native-chat.agentSwitch.switchButton',
    'Switch account or agent'
  )

  const run = (row: SwitchRow, stopRunning: boolean): Promise<void> => {
    setSwitching(true)
    return switchToRow(row, stopRunning, agentSwitch, onSelectAntigravity)
      .then((outcome) => {
        if (outcome === 'turnRunning') {
          setRefused(true)
          setConfirming(row)
        }
      })
      .finally(() => setSwitching(false))
  }
  const pick = (row: SwitchRow): void => {
    if (row.value === value || row.disabled || switching) {
      return
    }
    if (busy) {
      setRefused(false)
      setConfirming(row)
      return
    }
    void run(row, false)
  }

  const spinner = switching ? <Loader2 className="size-3.5 animate-spin" /> : null
  const trigger =
    variant === 'pill' ? (
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="min-w-0 max-w-48 shrink"
        aria-disabled={switching || undefined}
        aria-busy={switching || undefined}
        aria-label={t(
          'components.native-chat.composer.pillAccessibleName',
          '{{value0}} {{value1}}',
          { value0: title, value1: currentLabel }
        )}
      >
        {value === `claude:${NINE_ROUTER_ACCOUNT_CHOICE}` ? (
          <NineRouterIcon size={14} className="shrink-0" />
        ) : (
          <AgentIcon agent={isTuiAgent(agent) ? agent : null} size={14} className="shrink-0" />
        )}
        <span className="truncate">{currentLabel}</span>
        {switching ? (
          <Loader2 className="size-3 animate-spin" />
        ) : (
          <ChevronDown className="size-3" />
        )}
      </Button>
    ) : variant === 'button' ? (
      <Button
        type="button"
        variant={prominent ? 'default' : 'outline'}
        size="xs"
        // A label that doesn't fit a narrow card wraps rather than truncating.
        className="h-auto min-h-6 whitespace-normal text-left"
        aria-disabled={switching || undefined}
        aria-busy={switching || undefined}
      >
        {switching ? <Loader2 className="animate-spin" /> : <ArrowLeftRight />}
        {actionLabel}
      </Button>
    ) : (
      <Button
        type="button"
        variant="chat-tool"
        size="icon-xs"
        aria-disabled={switching || undefined}
        aria-busy={switching || undefined}
        aria-label={actionLabel}
      >
        {spinner ?? <ArrowLeftRight className="size-3.5" />}
      </Button>
    )

  return (
    <>
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) {
            setNow(Date.now())
            setShowAll(false)
            onOpen?.()
          }
        }}
      >
        {variant === 'button' ? (
          <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        ) : (
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {variant === 'pill' ? title : actionLabel}
            </TooltipContent>
          </Tooltip>
        )}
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
              const newAgent =
                previous?.agent !== row.agent || previous?.nineRouter !== row.nineRouter
              return (
                <Fragment key={row.value}>
                  {previous && (newAgent || previous.group !== row.group) ? (
                    <DropdownMenuSeparator />
                  ) : null}
                  {newAgent ? (
                    <DropdownMenuLabel>
                      <span className="flex items-center gap-2">
                        {row.nineRouter ? (
                          <NineRouterIcon size={14} />
                        ) : (
                          <AgentIcon agent={isTuiAgent(row.agent) ? row.agent : null} size={14} />
                        )}
                        {row.nineRouter ? '9router' : structuredAgentLabel(row.agent)}
                      </span>
                    </DropdownMenuLabel>
                  ) : null}
                  <DropdownMenuRadioItem
                    value={row.value}
                    disabled={row.disabled}
                    onSelect={() => pick(row)}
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
                </Fragment>
              )
            })}
          </DropdownMenuRadioGroup>
          {hiddenCount > 0 ? (
            <DropdownMenuItem
              onSelect={(event) => {
                // Why: keep the menu open so the added providers show in place.
                event.preventDefault()
                setShowAll(true)
              }}
            >
              <span className="text-xs text-muted-foreground">
                {t('components.native-chat.agentSwitch.showAll', 'Show all providers')}
              </span>
            </DropdownMenuItem>
          ) : null}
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
      <Dialog open={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>
              {t('components.native-chat.agentSwitch.stopAndSwitch', 'Stop and switch')}
            </DialogTitle>
            <DialogDescription>
              {refused
                ? t(
                    'components.native-chat.agentSwitch.refusedTurnRunning',
                    "The agent is still responding, so the chat wasn't switched. Stop the turn and continue on {{target}}?",
                    { target: confirming?.destination ?? '' }
                  )
                : t(
                    'components.native-chat.agentSwitch.stopAndSwitchBody',
                    'This stops the current turn and continues the chat on {{target}}.',
                    { target: confirming?.destination ?? '' }
                  )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setConfirming(null)}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              size="sm"
              disabled={switching}
              onClick={() => {
                const row = confirming
                setConfirming(null)
                if (row) {
                  void run(row, true)
                }
              }}
            >
              {t('components.native-chat.agentSwitch.stopAndSwitch', 'Stop and switch')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
