import { afterEach, expect, it, vi } from 'vitest'
import { installClaudeLoginRenewal } from '../../claude-accounts/idle-renewal/claude-login-renewal'
import { OAuthUsageError } from '../providers/claude/claude-oauth-usage-error'
import { fetchClaudeOAuthUsage } from '../providers/claude/claude-oauth-usage-request'
import { clearClaudeUsageAdmissionForTests } from '../providers/claude/claude-usage-admission'
import { RateLimitService } from './rate-limit-service'

const testState = vi.hoisted(() => ({
  token: 'expired-token',
  expiresAt: Date.parse('2026-11-28T11:00:00Z')
}))

vi.mock('../providers/claude/claude-oauth-credentials', () => ({
  readClaudeOAuthCredentials: async () => ({
    token: testState.token,
    accessTokenExpiresAt: testState.expiresAt,
    hasRefreshableCredentials: true,
    source: 'credentials-file'
  }),
  resolveClaudeOAuthCredentialReadOptions: (auth?: { configDir?: string }) =>
    auth?.configDir ? { configDir: auth.configDir } : undefined
}))
vi.mock('../providers/claude/claude-oauth-usage-request', async (importOriginal) => {
  const actual = await importOriginal<{ fetchClaudeOAuthUsage: typeof fetchClaudeOAuthUsage }>()
  return { ...actual, fetchClaudeOAuthUsage: vi.fn() }
})
vi.mock('../../claude-accounts/profiles/routing/claude-profile-installed-router', () => ({
  getClaudeProfileRouter: () => ({
    userConfigDir: () => undefined,
    accountUsagePreparation: (id: string) => {
      const configDir = `/accounts/${id}`
      return { configDir, envPatch: { CLAUDE_CONFIG_DIR: configDir }, provenance: 'managed' }
    }
  }),
  getClaudeWslProfileRouter: () => null
}))

vi.mock('../../minimax/minimax-cookie-store', () => ({
  hasMiniMaxSessionCookie: async () => false
}))
vi.mock('../../minimax/minimax-api-key-store', () => ({ hasMiniMaxApiKey: async () => false }))
vi.mock('../../zcode/zcode-plan-api-key-store', () => ({ hasZcodePlanApiKey: async () => false }))
vi.mock('../../codex-cli/command', () => ({ resolveClaudeCommandAsync: async () => '/bin/cl' }))
vi.mock('../../claude/cli-capabilities/claude-hook-event-versions', () => ({
  probeRecentClaudeCliVersion: async () => '2.1.500'
}))

const start = Date.parse('2026-11-28T12:00:00Z')

afterEach(() => {
  clearClaudeUsageAdmissionForTests()
  vi.useRealTimers()
  vi.mocked(fetchClaudeOAuthUsage).mockReset()
  testState.token = 'expired-token'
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
  testState.token = 'refreshed-token'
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

it('reads every saved account on a manual Refresh, however recent its last read', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(start)
  const reading = (usedPercent: number) => ({
    provider: 'claude' as const,
    status: 'ok' as const,
    session: { usedPercent, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: null,
    updatedAt: Date.now(),
    error: null
  })
  vi.mocked(fetchClaudeOAuthUsage).mockImplementation(async () => reading(10))
  const service = new RateLimitService()
  service.setProviderUsagePolicyResolver((provider) =>
    provider === 'claude' ? 'enabled' : 'disabled'
  )
  service.setInactiveClaudeAccountsResolver(() => [{ id: 'idle' }])
  await service.fetchInactiveClaudeAccountsOnOpen()
  vi.mocked(fetchClaudeOAuthUsage).mockImplementation(async () => reading(47))
  // Past the shared request reuse, still inside the open's debounce.
  vi.setSystemTime(start + 30_000)
  const state = await service.refresh(['claude'])
  service.stop()
  expect(state.inactiveClaudeAccounts[0]?.rateLimits?.session?.usedPercent).toBe(47)
})
