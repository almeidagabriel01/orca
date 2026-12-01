import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { useTranslate } from '@/i18n/use-translate'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import { isTuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent-config'
import type { AgentSessionAgentSwitchMark } from '../../../../../../shared/agent-session/conversation-context/agent-session-agent-switch'

/** The rule where a chat moved to another agent or account; its source in the tooltip. */
export function NativeChatAgentSwitchRow({
  mark
}: {
  mark: AgentSessionAgentSwitchMark
}): React.JSX.Element {
  const t = useTranslate()
  const toAgent = structuredAgentLabel(mark.toAgent)
  const fromAgent = structuredAgentLabel(mark.fromAgent)
  const label =
    mark.kind === 'account'
      ? mark.toAccountLabel
        ? t(
            'components.native-chat.agentSwitch.accountSwitched',
            'Account switched to {{account}}',
            {
              account: mark.toAccountLabel
            }
          )
        : t('components.native-chat.agentSwitch.accountSwitchedUnnamed', 'Account switched')
      : mark.toAccountLabel
        ? t(
            'components.native-chat.agentSwitch.continuedWith',
            'Continued with {{agent}} · {{account}}',
            {
              agent: toAgent,
              account: mark.toAccountLabel
            }
          )
        : t('components.native-chat.agentSwitch.continuedWithAgent', 'Continued with {{agent}}', {
            agent: toAgent
          })
  const from = mark.fromAccountLabel ? `${fromAgent} · ${mark.fromAccountLabel}` : fromAgent
  // The chat stays on screen above the rule, so what the new agent was handed is not shown again.
  return (
    <div className="flex items-center gap-3 py-2 text-xs text-chat-foreground-faint">
      <span aria-hidden className="h-px min-w-6 flex-1 bg-border" />
      <span
        title={t('components.native-chat.agentSwitch.from', 'From {{from}}', { from })}
        className="inline-flex min-w-0 max-w-[80%] items-center gap-1.5"
      >
        <AgentIcon
          agent={isTuiAgent(mark.toAgent) ? mark.toAgent : null}
          size={14}
          className="shrink-0"
        />
        <span className="min-w-0 truncate">{label}</span>
      </span>
      <span aria-hidden className="h-px min-w-6 flex-1 bg-border" />
    </div>
  )
}
