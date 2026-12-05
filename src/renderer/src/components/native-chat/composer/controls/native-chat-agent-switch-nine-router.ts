import { NINE_ROUTER_ACCOUNT_CHOICE } from '../../../../../../shared/nine-router/nine-router-contract'
import type { SwitchRow } from './native-chat-agent-switch-rows'

/** 9router picks the model and account itself, so it is one row with no usage of its own. */
export function nineRouterSwitchRow(
  current: boolean,
  inUse: string,
  claudeName: string
): SwitchRow {
  return {
    value: `claude:${NINE_ROUTER_ACCOUNT_CHOICE}`,
    agent: 'claude',
    group: 'claude',
    label: '9router',
    ...(current ? { description: inUse } : {}),
    disabled: false,
    destination: `${claudeName} · 9router`,
    target: { agent: 'claude', accountChoice: NINE_ROUTER_ACCOUNT_CHOICE }
  }
}
