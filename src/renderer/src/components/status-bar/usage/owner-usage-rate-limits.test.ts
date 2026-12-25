import { expect, it } from 'vitest'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { createEmptyRateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import { resolveOwnerUsageRateLimits } from './owner-usage-rate-limits'

it('shows a not-set-up chip only for providers whose CLI the owning host has', () => {
  const ok = (provider: 'claude' | 'kimi'): ProviderRateLimits => ({
    provider,
    status: 'ok',
    error: null,
    updatedAt: 1,
    weekly: null,
    session: { usedPercent: 10, windowMinutes: 300, resetsAt: null, resetDescription: null }
  })
  const local = createEmptyRateLimitState({ claude: ok('claude'), kimi: ok('kimi') })
  const missing: ProviderRateLimits = {
    ...ok('kimi'),
    status: 'unavailable',
    session: null,
    usageMetadata: { failureKind: 'cli-unavailable' }
  }
  const remote = createEmptyRateLimitState({ claude: ok('claude'), kimi: missing })
  const resolve = (installedAgents: TuiAgent[] | null) =>
    resolveOwnerUsageRateLimits(local, {
      kind: 'remote',
      ownerLabel: 'vps',
      rateLimits: remote,
      installedAgents
    }).kimi

  expect(resolve(['claude'])).toBe(missing)
  expect(resolve(null)).toBe(missing)
  expect(resolve(['claude', 'kimi'])?.usageMetadata?.ownerNotSetUp).toEqual({
    kind: 'not-configured',
    ownerLabel: 'vps',
    signInSavedHereOnly: false
  })
})
