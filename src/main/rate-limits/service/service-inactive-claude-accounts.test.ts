import { afterEach, expect, it, vi } from 'vitest'
import { OAuthUsageError } from '../providers/claude/claude-oauth-usage-error'
import { fetchClaudeOAuthUsage } from '../providers/claude/claude-oauth-usage-request'
import { installClaudeLoginRenewal } from '../../claude-accounts/idle-renewal/claude-login-renewal'
import { RateLimitService } from './rate-limit-service'

const credentials = vi.hoisted(() => ({
  token: 'expired-token',
  expiresAt: Date.parse('2026-11-28T11:00:00Z')
}))

vi.mock('../providers/claude/claude-oauth-credentials', () => ({
  readClaudeOAuthCredentials: async () => ({
    token: credentials.token,
    accessTokenExpiresAt: credentials.expiresAt,
    hasRefreshableCredentials: true,
    source: 'credentials-file'
  }),
  resolveClaudeOAuthCredentialReadOptions: () => undefined
}))
vi.mock('../providers/claude/claude-oauth-usage-request', () => ({
  fetchClaudeOAuthUsage: vi.fn()
}))
vi.mock('../../claude-accounts/profiles/routing/claude-profile-installed-router', () => ({
  getClaudeProfileRouter: () => ({
    accountUsagePreparation: (id: string) => ({
      configDir: `/accounts/${id}`,
      envPatch: { CLAUDE_CONFIG_DIR: `/accounts/${id}` },
      provenance: 'managed'
    })
  }),
  getClaudeWslProfileRouter: () => null
}))

vi.mock('../../minimax/minimax-cookie-store', () => ({
  hasMiniMaxSessionCookie: async () => false
}))
vi.mock('../../minimax/minimax-api-key-store', () => ({ hasMiniMaxApiKey: async () => false }))
vi.mock('../../zcode/zcode-plan-api-key-store', () => ({ hasZcodePlanApiKey: async () => false }))

const start = Date.parse('2026-11-28T12:00:00Z')

afterEach(() => {
  vi.useRealTimers()
  vi.mocked(fetchClaudeOAuthUsage).mockReset()
  credentials.token = 'expired-token'
  credentials.expiresAt = Date.parse('2026-11-28T11:00:00Z')
})

it('does not re-send an inactive account token the usage server rejected', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(start)
  vi.mocked(fetchClaudeOAuthUsage).mockRejectedValue(
    new OAuthUsageError('OAuth API returned 401', 401, true)
  )
  const service = new RateLimitService()
  service.setInactiveClaudeAccountsResolver(() => [{ id: 'idle' }])

  for (let pass = 0; pass < 3; pass++) {
    vi.setSystemTime(start + pass * 61_000)
    await service.fetchInactiveClaudeAccountsOnOpen()
  }
  expect(fetchClaudeOAuthUsage).toHaveBeenCalledTimes(1)
  const { inactiveClaudeAccounts } = await service.getState()
  expect(inactiveClaudeAccounts[0]?.rateLimits?.usageMetadata?.failureKind).toBe('stale-token')

  // A wrongly stored expiry still gets one try an hour, far below the 429 trigger.
  vi.setSystemTime(start + 3_600_000)
  await service.fetchInactiveClaudeAccountsOnOpen()
  expect(fetchClaudeOAuthUsage).toHaveBeenCalledTimes(2)

  credentials.token = 'refreshed-token'
  vi.setSystemTime(start + 3_661_000)
  await service.fetchInactiveClaudeAccountsOnOpen()
  expect(fetchClaudeOAuthUsage).toHaveBeenCalledTimes(3)
  expect(vi.mocked(fetchClaudeOAuthUsage).mock.calls[2]?.[0]).toBe('refreshed-token')
})

it.each([
  [
    'a server error',
    new OAuthUsageError('OAuth API returned 500', 500, false),
    credentials.expiresAt
  ],
  [
    'a missing scope',
    new OAuthUsageError('requires user:profile scope', 403, true),
    credentials.expiresAt
  ],
  [
    'a 401 before the stored expiry',
    new OAuthUsageError('OAuth API returned 401', 401, true),
    start + 3_600_000
  ]
])('keeps re-sending an inactive account token after %s', async (_label, error, expiresAt) => {
  vi.useFakeTimers()
  credentials.expiresAt = expiresAt
  vi.mocked(fetchClaudeOAuthUsage).mockRejectedValue(error)
  const service = new RateLimitService()
  service.setInactiveClaudeAccountsResolver(() => [{ id: 'idle' }])

  for (let pass = 0; pass < 2; pass++) {
    vi.setSystemTime(start + pass * 61_000)
    await service.fetchInactiveClaudeAccountsOnOpen()
  }
  expect(fetchClaudeOAuthUsage).toHaveBeenCalledTimes(2)
})

it('keeps the old reading marked as failed while a lapsed token cannot be read, then recovers', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(start)
  const reading = (usedPercent: number) => ({
    provider: 'claude' as const,
    status: 'ok' as const,
    session: null,
    weekly: { usedPercent, windowMinutes: 10080, resetsAt: null, resetDescription: null },
    updatedAt: Date.now(),
    error: null
  })
  vi.mocked(fetchClaudeOAuthUsage).mockImplementationOnce(async () => reading(100))
  const service = new RateLimitService()
  service.setInactiveClaudeAccountsResolver(() => [{ id: 'idle' }])
  const read = async (at: number) => {
    vi.setSystemTime(at)
    await service.fetchInactiveClaudeAccountsOnOpen()
    return (await service.getState()).inactiveClaudeAccounts[0]?.rateLimits
  }
  await read(start)

  vi.mocked(fetchClaudeOAuthUsage).mockRejectedValue(
    new OAuthUsageError('OAuth API returned 401', 401, true)
  )
  expect(await read(start + 22 * 3_600_000)).toMatchObject({
    status: 'error',
    updatedAt: start,
    weekly: { usedPercent: 100 },
    usageMetadata: { failureKind: 'stale-token' }
  })

  // Claude ran in this account and renewed its login; the limit had been reset meanwhile.
  credentials.token = 'refreshed-token'
  vi.mocked(fetchClaudeOAuthUsage).mockImplementation(async () => reading(0))
  expect(await read(start + 23 * 3_600_000)).toMatchObject({
    status: 'ok',
    weekly: { usedPercent: 0 }
  })
})

it.each([
  ['network', 'network'],
  ['refused', 'missing-credentials']
] as const)('names a %s renewal failure on the lapsed account', async (reason, failureKind) => {
  vi.mocked(fetchClaudeOAuthUsage).mockRejectedValue(
    new OAuthUsageError('OAuth API returned 401', 401, true)
  )
  installClaudeLoginRenewal({ renew: async () => 'failed', failureFor: () => reason })
  const service = new RateLimitService()
  service.setInactiveClaudeAccountsResolver(() => [{ id: 'idle' }])
  await service.fetchInactiveClaudeAccountsOnOpen()
  const { inactiveClaudeAccounts } = await service.getState()
  installClaudeLoginRenewal(null)
  expect(inactiveClaudeAccounts[0]?.rateLimits?.usageMetadata?.failureKind).toBe(failureKind)
})
