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

function usage(provider: 'claude' | 'codex'): ProviderRateLimits {
  return {
    provider,
    session: { usedPercent: 12, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: null,
    status: 'ok',
    error: null,
    updatedAt: 1
  }
}

function ownerUsage(): OwnerUsageRateLimits {
  const saved = ['current-login', 'spare-login'].map((id) => ({
    id,
    email: `${id}@example.com`,
    createdAt: 1,
    updatedAt: 1,
    lastAuthenticatedAt: 1
  }))
  const rateLimits = createEmptyRateLimitState()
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

it.each([
  ['Claude', () => <ClaudeSwitcherMenu claude={usage('claude')} ownerUsage={ownerUsage()} />],
  ['Codex', () => <CodexSwitcherMenu codex={usage('codex')} ownerUsage={ownerUsage()} />]
])('the usage bar %s menu lists every account and a click switches none', async (name, menu) => {
  render(<TooltipProvider>{menu()}</TooltipProvider>)
  fireEvent.pointerDown(screen.getByRole('button', { name: `Open ${name} details and accounts` }), {
    button: 0,
    ctrlKey: false
  })

  await screen.findByRole('menuitem', { name: /Manage Accounts/ })
  expect(screen.getByRole('menu').textContent).toContain('current-login')
  fireEvent.click(screen.getByText(/spare-login/))
  expect(callRuntimeRpc.mock.calls.filter((call) => /select/i.test(JSON.stringify(call)))).toEqual(
    []
  )
})
