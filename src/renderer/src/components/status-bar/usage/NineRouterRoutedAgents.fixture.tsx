import type {
  ProviderRateLimits,
  RateLimitWindow
} from '#shared/agent-usage/rate-limits/rate-limit-types'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { nineRouterStatusFixture } from './nine-router-status-fixture-data'
import { ProviderDetailsMenu } from './ProviderDetailsMenu'
import { ProviderSegment } from './StatusBarProviderSegment'
import { UsageRowSessionsScope } from './usage-agent-sessions-view'
import type { UsageAgentSession, UsageSessionProvider } from './usage-account-sessions'

const NOW = Date.now()
const { accounts } = nineRouterStatusFixture(NOW)

const win = (usedPercent: number, windowMinutes: number): RateLimitWindow => ({
  usedPercent,
  windowMinutes,
  resetsAt: NOW + (windowMinutes / 2) * 60_000,
  resetDescription: null
})

const reading = (provider: UsageSessionProvider): ProviderRateLimits => {
  const account = accounts.find((candidate) => candidate.provider === provider)!
  return {
    provider,
    session: account.usage5h === null ? null : win(account.usage5h, 300),
    weekly: account.usage7d === null ? null : win(account.usage7d, 10_080),
    updatedAt: NOW,
    error: null,
    status: 'ok'
  }
}

const chat = (
  sessionId: string,
  provider: UsageSessionProvider,
  title: string
): UsageAgentSession => ({
  key: `chat:${sessionId}`,
  provider,
  account: { kind: 'selected' },
  state: 'working',
  title,
  workspaceId: 'repo::/feature',
  providerSessionId: sessionId,
  since: NOW - 3 * 60_000,
  open: { kind: 'chat', workspaceId: 'repo::/feature', sessionId }
})

const SESSIONS = [
  chat('plan', 'claude', 'Plan the billing migration'),
  chat('tests', 'claude', 'Fix flaky test'),
  chat('long', 'claude', 'Rewrite the onboarding checklist so it also covers paired servers'),
  chat('codex-fix', 'codex', 'Port the usage bar'),
  chat('agy-docs', 'antigravity', 'Write the docs')
]
const sessionsOf = (provider: UsageSessionProvider): UsageAgentSession[] =>
  SESSIONS.filter((session) => session.provider === provider)

export const bar = defineFixture({
  width: 1000,
  render: () => (
    <div className="flex h-9 items-center gap-4 whitespace-nowrap bg-background px-3 text-xs">
      {(['claude', 'codex', 'antigravity'] as const).map((provider) => (
        <ProviderSegment
          key={provider}
          p={reading(provider)}
          display="used"
          mode="verbose"
          sessions={sessionsOf(provider)}
        />
      ))}
    </div>
  )
})

function details(provider: UsageSessionProvider, label: string, height: number) {
  return defineFixture({
    width: 520,
    render: () => (
      <div style={{ height }}>
        <UsageRowSessionsScope
          sessions={sessionsOf(provider)}
          owner={{ kind: 'local' }}
          routed={accounts.filter((account) => account.provider === provider)}
        >
          <ProviderDetailsMenu provider={reading(provider)} ariaLabel={label} open />
        </UsageRowSessionsScope>
      </div>
    )
  })
}

export const claudeDetails = details('claude', 'Claude', 640)
export const codexDetails = details('codex', 'Codex', 420)
export const antigravityDetails = details('antigravity', 'Antigravity', 420)
