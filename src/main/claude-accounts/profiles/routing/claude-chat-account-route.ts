import { AGENT_CHAT_SYSTEM_ACCOUNT } from '../../../../shared/agent-launch/accounts/agent-chat-account-choice'
import { NINE_ROUTER_ACCOUNT_CHOICE } from '../../../../shared/nine-router/nine-router-contract'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import { findClaudeAccount } from '../../selection/runtime-selection'
import { claudeChatAccountMissing } from './claude-profile-launch-errors'

/** The saved account a chat's `accountChoice` runs on: null for System default, undefined to follow
 *  the host's selection. A chosen account that is gone, or lives in WSL, refuses: falling back
 *  would run another account. */
export function claudeChatAccountId(
  settings: Pick<GlobalSettings, 'claudeManagedAccounts'>,
  accountChoice: string | undefined
): string | null | undefined {
  // 9router runs on no saved account: it only swaps the endpoint (see ClaudeProfileRouter.launchEnv).
  if (
    accountChoice === undefined ||
    accountChoice === AGENT_CHAT_SYSTEM_ACCOUNT ||
    accountChoice === NINE_ROUTER_ACCOUNT_CHOICE
  ) {
    return accountChoice === undefined ? undefined : null
  }
  const saved = findClaudeAccount(settings, accountChoice)
  if (!saved || saved.managedAuthRuntime === 'wsl') {
    throw claudeChatAccountMissing()
  }
  return saved.id
}
