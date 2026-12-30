// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { ProviderAccountsSnapshot } from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import { useAppStore } from '@/store/index'
import { createEmptyRateLimitState } from '#shared/agent-usage/rate-limits/rate-limit-state-factory'
import type { ProviderRateLimits } from '#shared/agent-usage/rate-limits/rate-limit-types'
import { getDefaultSettings } from '#shared/orca-profiles/constants'
import type { OwnerUsageRateLimits } from '../usage/use-owner-usage-rate-limits'
import { AntigravitySwitcherMenu } from './AntigravitySwitcherMenu'
import { ClaudeSwitcherMenu } from './ClaudeSwitcherMenu'
import { CodexSwitcherMenu } from './CodexSwitcherMenu'

const { callRuntimeRpc } = vi.hoisted(() => ({ callRuntimeRpc: vi.fn(async () => ({})) }))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc }))
vi.mock('@/runtime/hosts/capabilities/windows-terminal-capabilities', () => ({
  getWindowsTerminalCapabilityOwnerKey: () => 'remote-1',
  useWindowsTerminalCapabilities: () => ({
    wslAvailable: false,
    wslDistros: [],
    hostPlatform: 'linux',
    isLoading: false
  })
}))

const DAY = 86_400_000

function usage(
  provider: 'claude' | 'codex' | 'antigravity',
  weeklyUsed: number
): ProviderRateLimits {
  const now = Date.now()
  return {
    provider,
    session: null,
    weekly: {
      usedPercent: weeklyUsed,
      windowMinutes: 10_080,
      resetsAt: now + 3.5 * DAY,
      resetDescription: null
    },
    status: 'ok',
    error: null,
    updatedAt: now
  }
}

function ownerUsage(antigravityActive = 'current-login'): OwnerUsageRateLimits {
  const saved = ['current-login', 'spare-login'].map((id) => ({
    id,
    email: `${id}@example.com`,
    createdAt: 1,
    updatedAt: 1,
    lastAuthenticatedAt: 1
  }))
  const spare = (provider: 'claude' | 'codex') => [
    {
      accountId: 'spare-login',
      rateLimits: usage(provider, 23),
      updatedAt: Date.now(),
      isFetching: false
    }
  ]
  const rateLimits = createEmptyRateLimitState({
    inactiveClaudeAccounts: spare('claude'),
    inactiveCodexAccounts: spare('codex'),
    antigravityAccounts: ['current-login', 'spare-login'].map((id) => ({
      accountId: id,
      email: `${id}@example.com`,
      active: id === antigravityActive,
      selected: id === antigravityActive,
      rateLimits: usage('antigravity', 23)
    }))
  })
  const accounts: ProviderAccountsSnapshot = {
    claude: {
      accounts: saved.map((account) => ({ ...account, authMethod: 'subscription-oauth' })),
      activeAccountId: 'current-login'
    },
    codex: { accounts: saved, activeAccountId: 'current-login' },
    rateLimits
  }
  return {
    owner: { target: { kind: 'environment', environmentId: 'remote-1' }, wslHostDistro: null },
    rateLimits,
    accounts,
    remoteOwner: { environmentId: 'remote-1', label: 'Remote host' },
    refreshRemote: null
  }
}

beforeEach(() => {
  useAppStore.setState(useAppStore.getInitialState(), true)
  useAppStore.setState({
    settings: { ...getDefaultSettings('/fixture'), activeRuntimeEnvironmentId: 'remote-1' }
  })
})
afterEach(cleanup)

const row = (name: RegExp) => screen.getByText(name).closest('[role=menuitem]')?.parentElement

it.each([
  ['Claude', () => <ClaudeSwitcherMenu claude={usage('claude', 80)} ownerUsage={ownerUsage()} />],
  ['Codex', () => <CodexSwitcherMenu codex={usage('codex', 80)} ownerUsage={ownerUsage()} />]
])(
  'the usage bar %s menu lists every account, paces the one in use and a click switches none',
  async (name, menu) => {
    render(<TooltipProvider>{menu()}</TooltipProvider>)
    fireEvent.pointerDown(
      screen.getByRole('button', { name: `Open ${name} details and accounts` }),
      {
        button: 0,
        ctrlKey: false
      }
    )

    await screen.findByRole('menuitem', { name: /Manage Accounts/ })
    const current = row(/current-login/)?.textContent
    expect(current).toContain('80%')
    expect(current).toMatch(
      /Expected 50%.*30% over pace.*Runs out .*Today \d+% of the daily budget/
    )
    expect(screen.getByRole('menuitem', { description: /Expected 50%/ })).toBeDefined()
    expect(row(/spare-login/)?.textContent).toContain('23%')
    expect(row(/spare-login/)?.textContent).not.toContain('Expected')
    fireEvent.click(screen.getByText(/spare-login/))
    expect(
      callRuntimeRpc.mock.calls.filter((call) => /select/i.test(JSON.stringify(call)))
    ).toEqual([])
  }
)

it.each(['current-login', 'unsaved-login'])(
  'the usage bar Antigravity menu paces only the account in use: %s',
  async (login) => {
    const antigravity = {
      ...usage('antigravity', 80),
      usageMetadata: {
        account: {
          id: login === 'current-login' ? login : null,
          email: `${login}@example.com`
        }
      }
    }
    render(
      <TooltipProvider>
        <AntigravitySwitcherMenu antigravity={antigravity} ownerUsage={ownerUsage(login)} />
      </TooltipProvider>
    )
    fireEvent.pointerDown(screen.getByRole('button', { name: /Open Antigravity details/ }), {
      button: 0,
      ctrlKey: false
    })

    await screen.findByRole('menuitem', { name: /Manage Accounts/ })
    const current = row(new RegExp(login))?.textContent
    expect(current).toContain('80%')
    expect(current).toMatch(
      /Expected 50%.*30% over pace.*Runs out .*Today \d+% of the daily budget/
    )
    expect(row(/spare-login/)?.textContent).toContain('23%')
    expect(row(/spare-login/)?.textContent).not.toContain('Expected')
  }
)
