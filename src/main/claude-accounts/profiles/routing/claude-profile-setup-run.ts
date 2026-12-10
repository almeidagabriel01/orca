import { getClaudeAgentViewService } from '../../../claude/agent-view/agent-view-service'
import { isAgentStatusHooksEnabledForAgent } from '../../../../shared/agent-hook-listener/configuration/agent-status-hooks-setting'
import { probeRecentClaudeCliVersion } from '../../../claude/cli-capabilities/claude-hook-event-versions'
import { resolveClaudeCommand } from '../../../codex-cli/command'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import type { ClaudeProfileDescriptor } from '../claude-profile-paths'
import type { ClaudeProfileSetupReport } from '../setup/claude-profile-setup'
import { runClaudeProfileSetupInWorker } from '../setup/claude-profile-setup-worker'

/** Run one account setup in the worker and prepare its agent view when it succeeded. */
export async function runClaudeProfileSetup(args: {
  dataRoot: string
  settings: Pick<GlobalSettings, 'agentStatusHooksEnabled' | 'disabledTuiAgents'>
  profile: ClaudeProfileDescriptor
  userHome: string
  userConfigDir: string | undefined
  runSetup?: typeof runClaudeProfileSetupInWorker
}): Promise<ClaudeProfileSetupReport> {
  const { dataRoot, profile } = args
  const hooks = isAgentStatusHooksEnabledForAgent(args.settings, 'claude')
  const claudeVersion = hooks ? await probeRecentClaudeCliVersion(resolveClaudeCommand()) : null
  const report = await (args.runSetup ?? runClaudeProfileSetupInWorker)({
    dataRoot,
    profile,
    userHome: args.userHome,
    userConfigDir: args.userConfigDir,
    hooks,
    claudeVersion: claudeVersion ?? undefined
  })
  if (report.outcome === 'prepared') {
    await getClaudeAgentViewService(dataRoot).prepareProfile(profile.home)
  }
  if (report.outcome === 'refused' || report.warnings.length > 0) {
    console.warn('[claude-profile] Account setup was incomplete:', report)
  }
  return report
}
