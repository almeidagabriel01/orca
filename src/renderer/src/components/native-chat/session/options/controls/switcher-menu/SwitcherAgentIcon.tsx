import { AgentVariantIcon } from '@/components/agent/icons/AgentVariantIcon'
import { AgentTypeIcon } from '@/components/agent/icons/agent-type-icon'
import { isTuiAgent } from '../../../../../../../../shared/agent-launch/catalog/tui-agent-config'

export function SwitcherAgentIcon({
  agent,
  size
}: {
  agent: string
  size: number
}): React.JSX.Element {
  return isTuiAgent(agent) ? (
    <AgentVariantIcon agent={agent} size={size} className="shrink-0" />
  ) : (
    <AgentTypeIcon agentType={agent} size={size} className="shrink-0" />
  )
}
