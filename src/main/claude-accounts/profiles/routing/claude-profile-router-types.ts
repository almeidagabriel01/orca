import type { ClaudeSetupRunner } from './claude-profile-launch-preparation'
import type { ClaudeManagedAccount } from '../../../../shared/agent-accounts/managed-account-types'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'

export type ClaudeProfileRouterSettings = Pick<
  GlobalSettings,
  | 'claudeManagedAccounts'
  | 'activeClaudeManagedAccountId'
  | 'activeClaudeManagedAccountIdsByRuntime'
  | 'agentStatusHooksEnabled'
  | 'agentDefaultEnv'
  | 'agentHookAdmission'
  | 'disabledTuiAgents'
  | 'accountNames'
  | 'nineRouterBaseUrl'
>

export type ClaudeProfileRouterArgs = {
  getSettings: () => ClaudeProfileRouterSettings
  saveAccounts?: (rows: ClaudeManagedAccount[]) => void
  dataRoot: string
  userHome?: string
  env?: NodeJS.ProcessEnv
  runSetup?: ClaudeSetupRunner
  refreshWaitMs?: number
}
