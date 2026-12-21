import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import type { UsageProviderKey } from './owner-usage-rate-limits'

// The CLI whose presence on a host makes a missing sign-in worth a chip; null for key-only providers.
const USAGE_PROVIDER_AGENTS: Record<UsageProviderKey, TuiAgent | null> = {
  claude: 'claude',
  codex: 'codex',
  gemini: 'gemini',
  opencodeGo: null,
  kimi: 'kimi',
  minimax: null,
  grok: 'grok',
  antigravity: null,
  cursor: 'cursor',
  copilot: 'copilot',
  zcode: null,
  muse: 'muse',
  deepseek: null,
  mistralVibe: 'mistral-vibe'
}

/** A provider the host never installed is not a setup gap there; absent inventory: not gated. */
export function hostLacksProviderCli(
  key: UsageProviderKey,
  installedAgents: readonly TuiAgent[] | null | undefined
): boolean {
  const agent = USAGE_PROVIDER_AGENTS[key]
  return installedAgents !== undefined && (!agent || !installedAgents?.includes(agent))
}
