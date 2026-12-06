import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { ActiveRateLimitProvider } from './service-types'

export function activeProviderReadings(
  state: Pick<
    RateLimitState,
    | 'claude'
    | 'codex'
    | 'gemini'
    | 'opencodeGo'
    | 'kimi'
    | 'minimax'
    | 'grok'
    | 'antigravity'
    | 'cursor'
    | 'copilot'
    | 'zcode'
    | 'muse'
    | 'deepseek'
  >
): Record<ActiveRateLimitProvider, ProviderRateLimits | null> {
  // Exhaustive provider keys prevent new providers from silently missing startup-error recovery.
  return {
    claude: state.claude,
    codex: state.codex,
    gemini: state.gemini,
    'opencode-go': state.opencodeGo,
    kimi: state.kimi,
    minimax: state.minimax,
    grok: state.grok,
    antigravity: state.antigravity,
    cursor: state.cursor,
    copilot: state.copilot,
    zcode: state.zcode,
    muse: state.muse,
    deepseek: state.deepseek
  }
}
