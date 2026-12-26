import {
  NINE_ROUTER_ACCOUNT_CHOICE,
  NINE_ROUTER_LABEL
} from '../../../../../../shared/nine-router/nine-router-contract'
import type { SwitchRow } from './native-chat-agent-switch-rows'

/** 9router picks the model and account itself, so it is one row with no usage of its own. */
export function nineRouterSwitchRow(current: boolean, inUse: string | null): SwitchRow {
  return {
    value: `claude:${NINE_ROUTER_ACCOUNT_CHOICE}`,
    agent: 'claude',
    group: 'agent',
    nineRouter: true,
    label: NINE_ROUTER_LABEL,
    ...(current && inUse ? { description: inUse } : {}),
    disabled: false,
    destination: '9router',
    target: { agent: 'claude', accountChoice: NINE_ROUTER_ACCOUNT_CHOICE }
  }
}
