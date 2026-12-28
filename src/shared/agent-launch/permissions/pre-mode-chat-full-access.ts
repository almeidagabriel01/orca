// Kept out of agent-chat-permission-mode: the chat journal's workers load that file, not the launch defaults.
import type { GlobalSettings } from '../../settings/global-settings-types'
import type { TuiAgent } from '../catalog/tui-agent'
import { resolvedTuiAgentArgsBypassPermissions } from '../choices/tui-agent-launch-defaults'
import type { AgentPermissionSettings } from './tui-agent-permission-choice'
import { YOLO_TUI_AGENT_ARGS } from './tui-agent-permissions'

/** Pre-mode chats inherit argument bypass as Full access; agents without bypass use the new-chat setting. */
export function preModeChatGetsFullAccess(
  agent: TuiAgent,
  settings: AgentPermissionSettings &
    Partial<
      Pick<GlobalSettings, 'agentDefaultArgs' | 'terminalWindowsShell' | 'nativeChatPermissionMode'>
    >,
  platform: NodeJS.Platform
): boolean {
  return agent in YOLO_TUI_AGENT_ARGS
    ? resolvedTuiAgentArgsBypassPermissions(agent, settings, platform)
    : settings.nativeChatPermissionMode === 'full-access'
}
