import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { AntigravityAccountState } from '../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import type { ClaudeRateLimitAccountsState } from '../../../../../shared/agent-accounts/managed-account-types'
import {
  NINE_ROUTER_ACCOUNT_CHOICE,
  NINE_ROUTER_CLAUDE_AGENT,
  NINE_ROUTER_CODEX_AGENT
} from '../../../../../shared/nine-router/nine-router-contract'
import type { AccountNames } from '../../../../../shared/agent-accounts/account-names'
import type { AgentDetectionTarget } from '@/lib/agent-session/launch/inventory/useDetectedAgents'
import { claudeChoiceRows } from '../../native-chat/composer/controls/host-claude-chat-accounts'
import { antigravitySwitchAccounts } from '../../native-chat/composer/controls/host-agent-account-labels'
import { MAIN_AGY_LOGIN_ID } from '../../native-chat/composer/controls/native-chat-agent-switch-account-rows'

/** A signed-in account a new chat can start on; the agent's "+" row repeats once per account. */
export type PickerAccount = {
  agent: 'claude' | 'codex' | 'antigravity'
  id: string
  label: string
  /** The host that owns the accounts, which Antigravity's selection must be sent to. */
  owner: RuntimeClientTarget
  /** Antigravity only: a saved account to select on the host before the chat starts. */
  agySelect?: string
  agyState?: AntigravityAccountState | null
}

/** 9router is its own agent in every menu; it travels as a Claude chat on this account id, nothing more. */
export const isNineRouterAccount = (account: Pick<PickerAccount, 'id'> | undefined): boolean =>
  account?.id === NINE_ROUTER_ACCOUNT_CHOICE

/** The terminal agent a 9router row starts: Codex always runs as a terminal, Claude's chat keeps its chat route. */
export function nineRouterTerminalAgent(
  account: Pick<PickerAccount, 'agent' | 'id'> | undefined,
  rowKind: string
): typeof NINE_ROUTER_CLAUDE_AGENT | typeof NINE_ROUTER_CODEX_AGENT | null {
  if (!account || !isNineRouterAccount(account)) {
    return null
  }
  if (account.agent === 'codex') {
    return NINE_ROUTER_CODEX_AGENT
  }
  return rowKind === 'chat' ? null : NINE_ROUTER_CLAUDE_AGENT
}

/** The host whose accounts the workspace uses; SSH workspaces have none this menu can read. */
export function accountOwnerForDetectionTarget(
  target: AgentDetectionTarget | undefined
): RuntimeClientTarget | null {
  if (target?.kind === 'local') {
    return { kind: 'local' }
  }
  return target?.kind === 'runtime'
    ? { kind: 'environment', environmentId: target.environmentId }
    : null
}

/** One row per account, only for agents with two or more: a single account is the agent's own row. */
export function newTabAccountRows(input: {
  owner: RuntimeClientTarget
  claude: ClaudeRateLimitAccountsState | null
  antigravity: AntigravityAccountState | null
  names: AccountNames | null | undefined
  ownLogin: string
}): PickerAccount[] {
  const { owner } = input
  const claude = input.claude
    ? claudeChoiceRows(input.claude, undefined, input.ownLogin).rows.map((row): PickerAccount => ({
        agent: 'claude',
        id: row.value,
        label: row.label,
        owner
      }))
    : []
  const agy = (antigravitySwitchAccounts(input.antigravity, input.names) ?? []).map(
    (account): PickerAccount => ({
      agent: 'antigravity',
      id: account.id,
      label: account.label,
      owner,
      agyState: input.antigravity,
      ...(account.id === MAIN_AGY_LOGIN_ID ? {} : { agySelect: account.id })
    })
  )
  return [...(claude.length > 1 ? claude : []), ...(agy.length > 1 ? agy : [])]
}
