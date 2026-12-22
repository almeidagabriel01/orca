import type { ClaudeSetupRunner } from './claude-profile-launch-preparation'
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
  dataRoot: string
  userHome?: string
  env?: NodeJS.ProcessEnv
  runSetup?: ClaudeSetupRunner
  refreshWaitMs?: number
}
