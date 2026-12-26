// The account a message was sent with: what the composer's account button showed at the time.

import {
  AGENT_CHAT_HOST_ACCOUNT,
  agentSwitchesChatAccount
} from '../../../agent-launch/accounts/agent-chat-account-choice'
import type { StructuredAgentSessionTargetSelection } from '../../requests/structured-agent-session-send-mutation'
import type { AgentSessionRecord } from '../agent-session-record'
import {
  isExternalStagedTarget,
  type StructuredAgentSessionStagedTargetSelection
} from './agent-session-provider-switch'

type AccountRecord = Pick<AgentSessionRecord, 'provider' | 'accountChoice'>

/** Keeps on a person's message the account the composer showed; `host` follows the host's. */
export function withShownAccount(
  target: StructuredAgentSessionStagedTargetSelection,
  record: AccountRecord | null | undefined
): StructuredAgentSessionStagedTargetSelection {
  if (
    !record ||
    target.accountChoice ||
    isExternalStagedTarget(target) ||
    !agentSwitchesChatAccount(target.agent)
  ) {
    return target
  }
  const shown = target.agent === record.provider ? record.accountChoice : undefined
  return { ...target, accountChoice: shown ?? AGENT_CHAT_HOST_ACCOUNT }
}

/** The send's pick, with the account shown when a person sent it (`record` set). */
export function sentWithShownAccount(
  targetSelection: StructuredAgentSessionStagedTargetSelection | undefined,
  record: AccountRecord | null | undefined
): { targetSelection?: StructuredAgentSessionStagedTargetSelection } {
  return targetSelection ? { targetSelection: withShownAccount(targetSelection, record) } : {}
}

/** `host` names no account to launch on. */
export function withoutHostAccount<T extends StructuredAgentSessionTargetSelection>(target: T): T {
  if (target.accountChoice !== AGENT_CHAT_HOST_ACCOUNT) {
    return target
  }
  const { accountChoice: _host, ...rest } = target
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: accountChoice is optional on every target.
  return rest as T
}

/** Another agent or another account: the chat must come to rest before the message can leave. */
export function targetNeedsHandover(
  record: AccountRecord | null | undefined,
  target: StructuredAgentSessionTargetSelection | undefined
): boolean {
  return (
    Boolean(record && target && target.agent !== record.provider) ||
    targetMovesAccount(record, target)
  )
}

/** Whether this agent must change accounts before the message can leave. */
export function targetMovesAccount(
  record: AccountRecord | null | undefined,
  target: StructuredAgentSessionTargetSelection | undefined
): boolean {
  return Boolean(
    record &&
    target?.accountChoice &&
    target.agent === record.provider &&
    target.accountChoice !== (record.accountChoice ?? AGENT_CHAT_HOST_ACCOUNT)
  )
}
