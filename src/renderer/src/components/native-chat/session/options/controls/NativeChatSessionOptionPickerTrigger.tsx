import { ChevronDown, Loader2, SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { AgentVariantIcon } from '@/components/agent/icons/AgentVariantIcon'
import { AgentTypeIcon } from '@/components/agent/icons/agent-type-icon'
import { cn } from '@/lib/class-names'
import { isTuiAgent } from '../../../../../../../shared/agent-launch/catalog/tui-agent-config'

export function NativeChatSessionOptionPickerTrigger({
  triggerRef,
  ...props
}: {
  agentIcon?: string | null
  /** The logo that stands in for the whole label in a compact toolbar. */
  compactAgentIcon?: string | null
  modelLabel: string
  /** The account's name, null while it loads; absent where the chat has none to show. */
  accountLabel?: string | null
  /** The options' values, shown after the model; empty when there are none to show. */
  optionsLabel: string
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
  const hasAccount = props.accountLabel !== undefined
  const accountName = props.accountLabel ?? t('common.loading', 'Loading…')
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <PopoverTrigger asChild>
          <Button
            ref={triggerRef}
            type="button"
            variant="ghost"
            size="xs"
            aria-label={
              hasAccount
                ? `${props.accessibleName}, ${accountTitle} ${accountName}`
                : props.accessibleName
            }
            aria-description={props.ariaDescription || undefined}
            aria-disabled={props.disabled || undefined}
            className={hasAccount ? 'max-w-96' : props.agentIcon ? 'max-w-72' : 'max-w-64'}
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
              {props.agentIcon && isTuiAgent(props.agentIcon) ? (
                <span
                  data-agent-icon={props.agentIcon}
                  aria-hidden
                  className="inline-flex shrink-0"
                >
                  <AgentVariantIcon agent={props.agentIcon} size={12} />
                </span>
              ) : null}
              <span className="truncate text-chat-foreground">{props.modelLabel}</span>
              {props.optionsLabel ? <span className="shrink-0">{props.optionsLabel}</span> : null}
              {hasAccount ? (
                <AccountName name={props.accountLabel} afterModel className="max-w-32" />
              ) : null}
              <ChevronDown className="size-3 shrink-0" />
            </span>
            <span data-composer-compact-icon aria-hidden className="-mx-0.5 hidden shrink-0">
              <span className="flex items-center gap-1">
                {!props.compactAgentIcon ? (
                  <SlidersHorizontal className="size-3.5" />
                ) : isTuiAgent(props.compactAgentIcon) ? (
                  <AgentVariantIcon agent={props.compactAgentIcon} size={14} className="size-3.5" />
                ) : (
                  <AgentTypeIcon
                    agentType={props.compactAgentIcon}
                    size={14}
                    className="size-3.5"
                  />
                )}
                {hasAccount ? (
                  <AccountName
                    name={props.accountLabel}
                    className="max-w-20 group-data-[terminal=true]/toolbar:hidden"
                  />
                ) : null}
              </span>
            </span>
          </Button>
        </PopoverTrigger>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        <div className="space-y-0.5">
          <div className="line-clamp-2 max-w-64 break-words">{props.tooltipLabel}</div>
          {hasAccount ? (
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

function AccountName({
  name,
  afterModel = false,
  className
}: {
  name: string | null | undefined
  afterModel?: boolean
  className: string
}): React.JSX.Element {
  return name ? (
    <span className={cn('truncate', className)}>
      {afterModel ? <span aria-hidden>· </span> : null}
      {name}
    </span>
  ) : (
    <Loader2 className="size-3 shrink-0 animate-spin" aria-hidden />
  )
}
