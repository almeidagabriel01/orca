import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { RateLimitServiceInactiveAccounts } from './service-inactive-accounts'
import {
  runSwitchAccountCheck,
  type SwitchAccountCheckProvider
} from './service-switch-account-check'
import { verifySingleInactiveAntigravityAccount } from './service-inactive-antigravity-verify'
import type { SwitchAccountCheckResult } from './service-types'
import { isClaudeReadingSpent } from './claude-account-spent'

export abstract class RateLimitServiceSwitchVerification extends RateLimitServiceInactiveAccounts {
  /** A saved Claude account (or the System default's usage key) whose last reading has its 5-hour
   *  or weekly window spent until a reset still ahead. */
  claudeAccountSpent(usageId: string, now = Date.now()): boolean {
    return isClaudeReadingSpent(this.inactiveClaudeCache.get(usageId), now)
  }

  /** Lazy per-candidate login check before an automatic switch, deduped and capped per 30 min. */
  verifyAccountForSwitch(
    provider: SwitchAccountCheckProvider,
    accountId: string,
    lastAuthenticatedAt = 0
  ): Promise<SwitchAccountCheckResult> {
    const cache = (p: 'claude' | 'codex') =>
      p === 'claude' ? this.inactiveClaudeCache : this.inactiveCodexCache
    return runSwitchAccountCheck(
      {
        checks: this.switchAccountChecks,
        isEnabled: (p) =>
          p === 'claude'
            ? this.isClaudeOAuthUsageEnabled() && this.isProviderUsageEnabled('claude')
            : this.isProviderUsageEnabled(p),
        isRetryAfterActive: (p, id) =>
          p !== 'antigravity' && this.isRetryAfterActive(cache(p).get(id) ?? null),
        findClaudeAccount: (id) => this.inactiveClaudeAccountsResolver?.().find((a) => a.id === id),
        findCodexAccount: (id) => this.inactiveCodexAccountsResolver?.().find((a) => a.id === id),
        verifyAntigravityAccount: (id, signal) =>
          verifySingleInactiveAntigravityAccount(this.inactiveAntigravityHost(), id, signal),
        beginCycle: (p) => {
          const controller = this.beginFetchCycle()
          const s = controller.signal
          const signal =
            p === 'claude'
              ? this.claudeUsageFetchSignal(s)
              : p === 'antigravity'
                ? AbortSignal.any([
                    this.providerUsageFetchSignal('antigravity', s),
                    this.antigravityUsageAbortController.signal
                  ])
                : this.providerUsageFetchSignal('codex', s)
          return { controller, signal }
        },
        finishCycle: (c) => this.finishFetchCycle(c),
        setFetching: (p, id, active) => {
          if (p === 'antigravity') {
            return
          }
          const set = p === 'claude' ? this.inactiveClaudeFetching : this.inactiveCodexFetching
          if (active ? (set.add(id), true) : set.delete(id)) {
            this.pushToRenderer()
          }
        },
        claudeReadContext: () => ({
          allowUsagePanelSupplement: this.shouldAllowClaudeUsagePanelSupplement(),
          networkProxySettings: this.networkProxySettingsResolver?.(),
          readsByHome: this.claudeReadsByHome(),
          rejectedTokensByHome: this.inactiveClaudeRejectedTokens
        }),
        networkProxySettings: () => this.networkProxySettingsResolver?.(),
        getCachedClaude: (id) => this.inactiveClaudeCache.get(id) ?? null,
        applyClaudeReading: (id, fresh, before, startedAt) => {
          if (this.isCurrentInactiveClaudeAccount(id)) {
            const cur = this.inactiveClaudeCache.get(id) ?? null
            const applied = this.mergeInactiveClaudeFetch(fresh, before, cur, startedAt)
            this.inactiveClaudeCache.set(id, applied)
            this.recordUsageReading(applied, id)
          }
        },
        applyCodexReading: (id, fresh) => {
          if (this.isCurrentInactiveCodexAccount(id)) {
            const applied = this.applyStalePolicy(fresh, this.inactiveCodexCache.get(id) ?? null)
            this.inactiveCodexCache.set(id, applied)
            this.recordUsageReading(applied, id)
          }
        },
        fetchCodexForHome: (account, home, signal) => this.fetchCodexForHome(account, home, signal)
      },
      provider,
      accountId,
      lastAuthenticatedAt
    )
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
