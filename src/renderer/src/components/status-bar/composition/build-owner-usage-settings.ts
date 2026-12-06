import type { RateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'

// Use owner-specific durable setup flags; viewer credentials cannot establish remote configuration.
export function buildOwnerUsageSettings(
  settings: GlobalSettings | null | undefined,
  rateLimits: RateLimitState,
  remoteOwned: boolean
) {
  return {
    ...(remoteOwned ? {} : settings),
    minimaxCookieConfigured: rateLimits.minimaxCookieConfigured,
    minimaxApiKeyConfigured: rateLimits.minimaxApiKeyConfigured,
    opencodeGoApiKeyConfigured: rateLimits.opencodeGoApiKeyConfigured,
    grokAuthConfigured: rateLimits.grokAuthConfigured,
    cursorAuthConfigured: rateLimits.cursorAuthConfigured,
    copilotAuthConfigured: rateLimits.copilotAuthConfigured,
    zcodePlanApiKeyConfigured: rateLimits.zcodePlanApiKeyConfigured,
    deepseekApiKeyConfigured: rateLimits.deepseekApiKeyConfigured
  }
}
