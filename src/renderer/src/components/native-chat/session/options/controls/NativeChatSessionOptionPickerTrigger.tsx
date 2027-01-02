import { ChevronDown, Loader2, SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { AgentVariantIcon } from '@/components/agent/icons/AgentVariantIcon'
import { AgentTypeIcon } from '@/components/agent/icons/agent-type-icon'
import { cn } from '@/lib/class-names'
import type { NativeChatComposerAccount } from '../../../composer/controls/use-native-chat-composer-account'
import { SwitcherUsageBar } from './switcher-menu/SwitcherAccountRow'
import { launchSettingsAgent } from '#shared/agent-launch/cloud/cloud-chat-agent'
import { isTuiAgent } from '../../../../../../../shared/agent-launch/catalog/tui-agent-config'
import { NativeChatEffortLabel } from './NativeChatEffortLabel'

export function NativeChatSessionOptionPickerTrigger({
  triggerRef,
  ...props
}: {
  agentIcon?: string | null
  /** The logo that stands in for the whole label in a compact toolbar. */
  compactAgentIcon?: string | null
  executionHostId?: string
  modelLabel: string
  /** The chat's account; absent where the chat has none to show. */
  account?: Pick<NativeChatComposerAccount, 'label' | 'usage'>
  answeringModel?: string
  /** The options' values, shown after the model; empty when there are none to show. */
  optionsLabel: string
  effort?: React.ComponentProps<typeof NativeChatEffortLabel>
  accessibleName: string
  ariaDescription?: string | null
  tooltipLabel: string
  pendingSwitchHint?: string | null
  disabled: boolean
  disabledReason: string | null
  dispatched: boolean
  triggerRef: React.Ref<HTMLButtonElement>
  onKeyDown: React.KeyboardEventHandler<HTMLButtonElement>
}): React.JSX.Element {
  const t = useTranslate()
  const accountTitle = t('components.native-chat.account.title', 'Account')
  const { account, optionsLabel, effort, answeringModel } = props
  const accountName = account?.label ?? t('common.loading', 'Loading…')
  const agentIcon = props.agentIcon ? launchSettingsAgent(props.agentIcon) : null
  const answeringLabel = answeringModel
    ? t('components.native-chat.composer.answeringModel', 'Answering model: {{model}}', {
        model: answeringModel
      })
    : undefined
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <PopoverTrigger asChild>
          <Button
            ref={triggerRef}
            type="button"
            variant={account ? 'ghost-disclosure' : 'chat-ghost'}
            size="xs"
            aria-label={[
              props.accessibleName,
              answeringLabel,
              account && `${accountTitle} ${accountName}`
            ]
              .filter(Boolean)
              .join(', ')}
            aria-description={props.ariaDescription || undefined}
            aria-disabled={props.disabled || undefined}
            className={
              answeringModel
                ? 'max-w-[min(24rem,100%)]'
                : account
                  ? 'max-w-96'
                  : props.agentIcon
                    ? 'max-w-72'
                    : 'max-w-64'
            }
            onClick={(event) => {
              if (props.disabled) {
                event.preventDefault()
              }
            }}
            onKeyDown={(event) => {
              if (props.disabled) {
                if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
                  event.preventDefault()
                }
                return
              }
              props.onKeyDown(event)
            }}
          >
            {/* Why: -mx-0.5 keeps the px-1.5 inset a direct svg child used to give xs buttons. */}
            <span data-composer-label className="-mx-0.5 flex min-w-0 items-center gap-1">
              {agentIcon ? (
                <span
                  data-agent-icon={props.agentIcon}
                  aria-hidden
                  className="inline-flex shrink-0"
                >
                  <AgentVariantIcon
                    agent={agentIcon}
                    executionHostId={props.executionHostId}
                    size={account ? 14 : 12}
                  />
                </span>
              ) : null}
              <span className={cn('truncate text-chat-foreground', account && 'font-medium')}>
                {props.modelLabel}
              </span>
              {optionsLabel ? (
                <span className="shrink-0">
                  {effort ? (
                    <>
                      <NativeChatEffortLabel {...effort} />
                      {optionsLabel.slice(effort.label.length)}
                    </>
                  ) : (
                    optionsLabel
                  )}
                </span>
              ) : null}
              {answeringModel ? (
                <>
                  <span className="shrink-0">→</span>
                  <span className="truncate text-chat-foreground">{answeringModel}</span>
                </>
              ) : null}
              {account ? (
                <>
                  <span aria-hidden className="mx-1 h-3.5 w-px shrink-0 bg-foreground/18" />
                  <TriggerAccount account={account} className="max-w-32" />
                </>
              ) : null}
              <ChevronDown className="size-3 shrink-0" />
            </span>
            <span data-composer-compact-icon aria-hidden className="-mx-0.5 hidden shrink-0">
              <span
                key={effort?.step?.value}
                data-effort-nudge={effort?.step?.direction}
                className="flex items-center gap-1"
              >
                {!props.compactAgentIcon ? (
                  <SlidersHorizontal className="size-3.5" />
                ) : isTuiAgent(props.compactAgentIcon) ? (
                  <AgentVariantIcon
                    agent={props.compactAgentIcon}
                    executionHostId={props.executionHostId}
                    size={14}
                    className="size-3.5"
                  />
                ) : (
                  <AgentTypeIcon
                    agentType={props.compactAgentIcon}
                    executionHostId={props.executionHostId}
                    size={14}
                    className="size-3.5"
                  />
                )}
                {account ? (
                  <>
                    <TriggerAccount
                      account={account}
                      className="max-w-20 group-data-[terminal=true]/toolbar:hidden"
                    />
                    <ChevronDown className="size-3 shrink-0" />
                  </>
                ) : null}
              </span>
            </span>
          </Button>
        </PopoverTrigger>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        <div className="space-y-0.5">
          <div className="line-clamp-2 max-w-64 break-words">{props.tooltipLabel}</div>
          {answeringLabel ? <div className="max-w-64 break-words">{answeringLabel}</div> : null}
          {account ? (
            <div className="max-w-64 break-words">
              {accountTitle}: {accountName}
            </div>
          ) : null}
          {props.pendingSwitchHint ? <div>{props.pendingSwitchHint}</div> : null}
          {props.disabledReason ? <div>{props.disabledReason}</div> : null}
          {props.dispatched ? (
            <div>
              {t(
                'components.native-chat.composer.sentNotConfirmed',
                'Sent to the agent — not confirmed'
              )}
            </div>
          ) : null}
        </div>
      </TooltipContent>
    </Tooltip>
  )
}

/** The account's name and how much of it is used. */
function TriggerAccount({
  account,
  className
}: {
  account: Pick<NativeChatComposerAccount, 'label' | 'usage'>
  className: string
}): React.JSX.Element {
  return account.label ? (
    <>
      <span className={cn('truncate text-chat-foreground', className)}>{account.label}</span>
      {account.usage ? (
        <SwitcherUsageBar usage={account.usage} className="ml-0.5 w-5.5 shrink-0" />
      ) : null}
    </>
  ) : (
    <Loader2 className="size-3 shrink-0 animate-spin" aria-hidden />
  )
}
