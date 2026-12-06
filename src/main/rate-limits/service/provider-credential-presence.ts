import { hasMiniMaxSessionCookie } from '../../minimax/minimax-cookie-store'
import { hasMiniMaxApiKey } from '../../minimax/minimax-api-key-store'
import { hasZcodePlanApiKey } from '../../zcode/zcode-plan-api-key-store'
import { hasDeepSeekApiKey } from '../../deepseek/deepseek-api-key-store'

export async function readProviderCredentialPresence(): Promise<{
  minimaxCookieConfigured: boolean
  minimaxApiKeyConfigured: boolean
  zcodePlanApiKeyConfigured: boolean
  deepseekApiKeyConfigured: boolean
}> {
  const [
    minimaxCookieConfigured,
    minimaxApiKeyConfigured,
    zcodePlanApiKeyConfigured,
    deepseekApiKeyConfigured
  ] = await Promise.all([
    hasMiniMaxSessionCookie(),
    hasMiniMaxApiKey(),
    hasZcodePlanApiKey(),
    hasDeepSeekApiKey()
  ])
  return {
    minimaxCookieConfigured,
    minimaxApiKeyConfigured,
    zcodePlanApiKeyConfigured,
    deepseekApiKeyConfigured
  }
}
