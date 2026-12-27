import { AGENT_CHAT_SYSTEM_ACCOUNT } from '#shared/agent-launch/accounts/agent-chat-account-choice'
import {
  agentSessionAccountHome,
  type AgentSessionAccountHome
} from '#shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { getClaudeProfileRouter } from '../../../claude-accounts/profiles/routing/claude-profile-installed-router'
import { applyStructuredChatWorkspaceTrust } from '../../../agent-launch/trust/agent-workspace-trust-spawn'
import { CLAUDE_STRUCTURED_AGENT } from '../../../claude/structured/claude-structured-agent-definition'
import { withoutInheritedClaudeConfigDir } from '../../../claude/structured/launch/claude-config-dir-pin'
import { claudeCloudConfigDir } from '../../../cloud-chat/launch/claude-cloud-config-dir'
import { resolveStructuredClaudeAccountHomePath } from '../environment/structured-agent-account-home'
import type {
  StructuredAgentAccountHomeRequest,
  StructuredAgentAccountHomeServices
} from './structured-agent-runtime-registration-types'

/** The home of the account a cloud chat starts on, which it then stays with. Only `checkCloudStart`
 *  picks that account, so a launch that names none is refused. */
export async function resolveClaudeCloudAccountHome(
  { launchEnv, location, purpose, workspacePath, accountChoice }: StructuredAgentAccountHomeRequest,
  services: StructuredAgentAccountHomeServices
): Promise<AgentSessionAccountHome> {
  if (purpose === 'launch') {
    const router = getClaudeProfileRouter()
    if (!accountChoice || (!router && accountChoice !== AGENT_CHAT_SYSTEM_ACCOUNT)) {
      throw new Error('Orca can’t tell which account this cloud chat runs on.')
    }
    // As local chats do: the account may not have its folder yet.
    await router?.prepareLaunch(accountChoice)
  }
  const home = await resolveStructuredClaudeAccountHomePath({
    launchEnv,
    wslDistro: null,
    ...(purpose === 'identity' ? { purpose } : {}),
    ...(accountChoice ? { accountChoice } : {}),
    getClaudeConfigDirectory: services.getClaudeConfigDirectory
  })
  if (purpose === 'launch' && workspacePath) {
    // Claude asks about an untrusted folder before it starts a cloud session, in a terminal nobody
    // sees.
    const configDir = claudeCloudConfigDir(home)
    await applyStructuredChatWorkspaceTrust('claude', {
      workspacePath: await workspacePath(),
      launchEnv: {
        ...withoutInheritedClaudeConfigDir({ ...process.env, ...launchEnv }),
        ...(configDir ? { CLAUDE_CONFIG_DIR: configDir } : {})
      },
      envIsComplete: true,
      wslDistro: null,
      settings: services.workspaceTrustSettings(),
      repoDecision: services.workspaceTrustRepoDecision(location)
    })
  }
  return agentSessionAccountHome(CLAUDE_STRUCTURED_AGENT, home)
}
