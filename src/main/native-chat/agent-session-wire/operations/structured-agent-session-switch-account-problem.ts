// Why a chat can't move to an account of its own: Claude asks its profile router; Codex reads the
// account's home, which refuses an account this host can't run.

import { agentSwitchesChatAccount } from '../../../../shared/agent-launch/accounts/agent-chat-account-choice'
import { formatAgentTypeLabel } from '../../../../shared/agent-status/presentation/agent-type-label'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { getClaudeProfileRouter } from '../../../claude-accounts/profiles/routing/claude-profile-installed-router'
import { claudeChatAccountChoiceProblem } from '../../../claude-accounts/selection/claude-chat-account-choice'
import type { StructuredAgentSessionHostDeps } from '../host/structured-agent-session-host-types'

const UNAVAILABLE = "That account isn't available on this host."

export async function agentSwitchAccountProblem(
  record: AgentSessionRecord,
  agent: string,
  accountChoice: string,
  launchAccountHome: StructuredAgentSessionHostDeps['launchAccountHome']
): Promise<string | null> {
  if (!agentSwitchesChatAccount(agent)) {
    return `${formatAgentTypeLabel(agent)} chats run on the host's account.`
  }
  if (record.location.wslDistro !== null) {
    return 'A chat in WSL runs on the account its distro selects.'
  }
  if (agent === 'claude') {
    return claudeChatAccountChoiceProblem(getClaudeProfileRouter(), accountChoice)
  }
  try {
    const home = await launchAccountHome?.(
      { ...record, provider: agent, accountChoice },
      'identity'
    )
    return home ? null : UNAVAILABLE
  } catch (error) {
    return error instanceof Error && error.message ? error.message : UNAVAILABLE
  }
}
