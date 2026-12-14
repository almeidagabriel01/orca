import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { RateLimitServiceCursorRefresh } from './service-cursor-refresh'
import { isClaudeReadingSpent } from './claude-account-spent'

export abstract class RateLimitServiceSwitchVerification extends RateLimitServiceCursorRefresh {
  /** A saved Claude account (or the System default's usage key) whose last reading has its 5-hour
   *  or weekly window spent until a reset still ahead. */
  claudeAccountSpent(usageId: string, now = Date.now()): boolean {
    return isClaudeReadingSpent(this.inactiveClaudeCache.get(usageId), now)
  }

  cacheInactiveAntigravityReading(accountId: string, reading: ProviderRateLimits): void {
    this.inactiveAntigravityCache.set(accountId, reading)
    this.pushToRenderer()
  }

  evictInactiveAntigravityCache(accountId: string): void {
    this.inactiveAntigravityCache.delete(accountId)
    this.inactiveAntigravityFetching.delete(accountId)
    this.pushToRenderer()
  }
}
