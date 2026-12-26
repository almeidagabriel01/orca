// Invented accounts and readings for the composer's account menu fixtures.
import type { ProviderAccountsSnapshot } from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import { createEmptyRateLimitState } from '../../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../../../shared/agent-usage/rate-limits/rate-limit-types'

const HOUR = 3_600_000
const stamp = { createdAt: 0, updatedAt: 0, lastAuthenticatedAt: 0 }
const account = (id: string, displayName: string) => ({
  id,
  displayName,
  email: `${id}@example.com`,
  ...stamp
})
const claudeAccount = (id: string, name: string) => ({
  ...account(id, name),
  authMethod: 'subscription-oauth' as const
})

export function switcherAccounts({
  single,
  many
}: {
  single?: boolean
  many?: boolean
}): Pick<ProviderAccountsSnapshot, 'claude' | 'codex'> {
  const extra = many ? Array.from({ length: 9 }, (_, index) => index + 1) : []
  const codex = [account('dev', 'Northwind Dev'), account('side', 'Personal')]
  return {
    claude: {
      accounts: [
        claudeAccount('personal', 'Personal'),
        claudeAccount('acme', 'Acme Studio'),
        claudeAccount('northwind', 'Northwind'),
        claudeAccount('marina', 'Marina Albuquerque Consulting'),
        ...extra.map((n) => claudeAccount(`extra-${n}`, `Client ${n}`))
      ],
      activeAccountId: 'acme',
      systemDefaultEmail: 'acme@example.com'
    },
    codex: {
      accounts: single ? codex.slice(0, 1) : codex,
      activeAccountId: 'dev',
      systemDefault: {
        hasAuth: false,
        authKind: 'oauth',
        email: null,
        providerAccountId: null,
        workspaceLabel: null
      }
    }
  }
}

export function switcherUsage(now: number): RateLimitState {
  const reading = (
    provider: 'claude' | 'codex',
    session: number,
    weekly: number
  ): ProviderRateLimits => ({
    provider,
    status: 'ok',
    error: null,
    updatedAt: now,
    session: {
      usedPercent: session,
      windowMinutes: 300,
      resetsAt: now + 2.2 * HOUR,
      resetDescription: null
    },
    weekly: {
      usedPercent: weekly,
      windowMinutes: 10080,
      resetsAt: now + 72 * HOUR,
      resetDescription: null
    }
  })
  const inactive = (accountId: string, rateLimits: ProviderRateLimits) => ({
    accountId,
    rateLimits,
    updatedAt: now,
    isFetching: false
  })
  return createEmptyRateLimitState({
    claude: {
      ...reading('claude', 40, 83),
      usageMetadata: {
        readingAccount: { accountId: 'acme', runtime: 'host', wslDistro: null }
      }
    },
    codex: reading('codex', 57, 41),
    inactiveClaudeAccounts: [
      inactive('personal', reading('claude', 34, 22)),
      inactive('northwind', reading('claude', 100, 60)),
      inactive('marina', reading('claude', 12, 4))
    ],
    inactiveCodexAccounts: [inactive('side', reading('codex', 3, 8))]
  })
}
