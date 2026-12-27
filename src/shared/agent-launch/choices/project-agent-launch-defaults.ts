import type { GlobalSettings } from '../../settings/global-settings-types'
import { isTuiAgent } from '../catalog/tui-agent-config'
import { launchSettingsAgent } from '../cloud/cloud-chat-agent'
import { normalizeAgentLaunchChoices, type AgentLaunchChoices } from './agent-launch-choices'
import { resolveAgentChoiceLayers } from './agent-choice-layers'
import type { TuiAgent } from '../catalog/tui-agent'
import {
  agentSupportsChatAccountChoice,
  isAgentChatAccountChoice
} from '../accounts/agent-chat-account-choice'

/** Project overrides stored on the owning host's repo record; unset fields inherit host settings. */
export type ProjectAgentLaunchDefaults = {
  defaultTuiAgent?: GlobalSettings['defaultTuiAgent']
  agentLaunchChoices?: AgentLaunchChoices
  /** The saved account a new chat runs on, per agent that takes one; unset follows the host. */
  agentAccounts?: Partial<Record<TuiAgent, string>>
  /** Whether new agents in this project open as chat or terminal TUI; unset follows the host. */
  defaultSurface?: ProjectAgentSurface
}

export type ProjectAgentSurface = 'chat' | 'terminal'

type SurfaceSettings = {
  agentDefaultSurface?: ProjectAgentSurface
  emptyWorkspaceAgentSurface?: ProjectAgentSurface
  nativeChatProviders?: Partial<Record<string, boolean>>
}

function normalizeAgentAccounts(value: unknown): Partial<Record<TuiAgent, string>> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {}
  }
  return Object.fromEntries(
    Object.entries(value).filter(
      ([agent, choice]) =>
        isTuiAgent(agent) &&
        agentSupportsChatAccountChoice(agent) &&
        isAgentChatAccountChoice(choice)
    )
  )
}

export function normalizeProjectAgentLaunchDefaults(
  value: unknown
): ProjectAgentLaunchDefaults | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined
  }
  const fields = new Map(Object.entries(value))
  const agent = fields.get('defaultTuiAgent')
  const choices = normalizeAgentLaunchChoices(fields.get('agentLaunchChoices'))
  const accounts = normalizeAgentAccounts(fields.get('agentAccounts'))
  const surface = fields.get('defaultSurface')
  const defaults: ProjectAgentLaunchDefaults = {
    ...(agent === 'blank' || (typeof agent === 'string' && isTuiAgent(agent))
      ? { defaultTuiAgent: agent }
      : {}),
    ...(Object.keys(choices).length ? { agentLaunchChoices: choices } : {}),
    ...(Object.keys(accounts).length ? { agentAccounts: accounts } : {}),
    ...(surface === 'chat' || surface === 'terminal' ? { defaultSurface: surface } : {})
  }
  return Object.keys(defaults).length ? defaults : undefined
}

/** The one place a project's defaults layer over the host's; explicit launch choices still win downstream. */
export function withProjectAgentLaunchDefaults<
  T extends ProjectAgentLaunchDefaults & SurfaceSettings
>(settings: T, repo: { agentLaunchDefaults?: ProjectAgentLaunchDefaults } | null | undefined): T {
  const defaults = repo?.agentLaunchDefaults
  if (!defaults) {
    return settings
  }
  const choices = { ...settings.agentLaunchChoices }
  for (const [agent, action] of Object.entries(defaults.agentLaunchChoices ?? {})) {
    if (isTuiAgent(agent)) {
      // A project model replaces the host model's options instead of inheriting its effort.
      choices[agent] = resolveAgentChoiceLayers({
        agent,
        defaults: choices[agent],
        action,
        argumentOwner: 'defaults'
      })
    }
  }
  return {
    ...settings,
    ...(defaults.defaultTuiAgent != null ? { defaultTuiAgent: defaults.defaultTuiAgent } : {}),
    agentLaunchChoices: choices,
    // The project's surface beats the host's global and per-agent chat choices.
    ...(defaults.defaultSurface
      ? {
          agentDefaultSurface: defaults.defaultSurface,
          emptyWorkspaceAgentSurface: defaults.defaultSurface,
          nativeChatProviders: {}
        }
      : {})
  }
}

/** The account a new chat of `agent` in this project starts on, when the project names one. */
export function projectAgentAccountChoice(
  repo: { agentLaunchDefaults?: ProjectAgentLaunchDefaults } | null | undefined,
  agent: string
): string | undefined {
  // A cloud chat runs on the account of the agent it belongs to.
  const local = launchSettingsAgent(agent)
  return isTuiAgent(local) ? repo?.agentLaunchDefaults?.agentAccounts?.[local] : undefined
}
