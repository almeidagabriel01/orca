import { join } from 'node:path'
import {
  agentWithLocalSettings,
  type CloudChatAgent
} from '#shared/agent-launch/cloud/cloud-chat-agent'
import { agentSessionSetupFor } from '#shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import {
  directoryAccountBinding,
  type AcpAccountBinding
} from '../../acp/launch/acp-account-binding'
import type { AcpLaunchSpec } from '../../acp/launch/acp-launch-contract'
import { withoutInheritedClaudeConfigDir } from '../../claude/structured/launch/claude-config-dir-pin'
import { claudeCloudConfigDir } from './claude-cloud-config-dir'
import { CLOUD_CHAT_ACP_DIALECT } from './cloud-chat-acp-dialect'

/** Resolves the user's own CLI; `withCloudChatBridge` then runs it for every message. */
function cloudChatLaunchSpec(vendor: {
  agent: CloudChatAgent
  command: string
  name: string
  account: AcpAccountBinding
  /** The release checked live to start, continue and read cloud conversations. */
  minimumVersion: string
  scrubEnvironment?: AcpLaunchSpec['scrubEnvironment']
}): AcpLaunchSpec {
  return {
    agent: vendor.agent,
    command: vendor.command,
    args: () => [],
    env: {},
    dialect: CLOUD_CHAT_ACP_DIALECT,
    loginCommand: agentSessionSetupFor(agentWithLocalSettings(vendor.agent))?.loginCommand ?? [],
    account: vendor.account,
    ...(vendor.scrubEnvironment ? { scrubEnvironment: vendor.scrubEnvironment } : {}),
    installDirectories: () => [],
    minimumVersions: [vendor.minimumVersion],
    modelDiscovery: {
      kind: 'unavailable',
      reason: `${vendor.name} picks the model of a cloud chat`
    },
    botToolsOff: `${vendor.name} cloud chats can't reach the tools on this computer`,
    transcriptImport: null,
    // Cloud conversations stay out of the history and resume commands on this computer.
    sessionHistory: {
      rowAgents: [],
      rowSessionId: (link) => link.handle.nativeId,
      parseResumeArgs: () => null
    },
    // A naming task would leave a cloud conversation of its own in the user's account.
    keepsEverySession: true,
    resumePreference: 'resume'
  }
}

const claudeHome = directoryAccountBinding('CLAUDE_CONFIG_DIR', (homePath) =>
  join(homePath, '.claude')
)

export const CLOUD_CHAT_LAUNCH_SPECS: readonly AcpLaunchSpec[] = [
  cloudChatLaunchSpec({
    agent: 'claude-cloud',
    command: 'claude',
    name: 'Claude',
    account: {
      ...claudeHome,
      environment: (home, env) => {
        const { CLAUDE_CONFIG_DIR: accountHome = '' } = claudeHome.environment(home, {})
        const configDir = claudeCloudConfigDir(accountHome)
        return {
          ...withoutInheritedClaudeConfigDir(env),
          ...(configDir ? { CLAUDE_CONFIG_DIR: configDir } : {})
        }
      }
    },
    minimumVersion: '2.1.358',
    // Without a folder of its own the chat is on the computer's default, whatever Orca inherited.
    scrubEnvironment: (env) => (env.CLAUDE_CONFIG_DIR ? [] : ['CLAUDE_CONFIG_DIR'])
  }),
  cloudChatLaunchSpec({
    agent: 'codex-cloud',
    command: 'codex',
    name: 'Codex',
    account: directoryAccountBinding('CODEX_HOME', (homePath) => join(homePath, '.codex')),
    minimumVersion: '0.178.0'
  })
]
