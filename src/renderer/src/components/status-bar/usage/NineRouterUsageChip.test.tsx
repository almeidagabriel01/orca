// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { NINE_ROUTER_UNREACHABLE } from '../../../../../shared/nine-router/nine-router-contract'
import { NineRouterAccountsCard } from './NineRouterAccountsCard'
import { NineRouterUsageChip, NineRouterUsageView } from './NineRouterUsageChip'

afterEach(cleanup)

it('shows per-provider use and a limited marker', () => {
  render(
    <NineRouterUsageView
      usage={{
        reachable: true,
        accounts: [],
        maxUtilization: null,
        providers: [
          {
            provider: 'claude',
            name: 'claude',
            used: 15_000,
            limit: null,
            resetsAt: null
          },
          {
            provider: 'codex',
            name: 'codex',
            used: 200,
            limit: 1000,
            resetsAt: '2026-12-04T14:00:00Z'
          }
        ]
      }}
    />
  )
  expect(screen.getByText('claude 15K · codex 200/1K (limited)')).toBeTruthy()
})

it('shows an unreachable state', () => {
  render(<NineRouterUsageView usage={NINE_ROUTER_UNREACHABLE} />)
  expect(screen.getByText('unreachable')).toBeTruthy()
})

it('renders nothing and reads nothing outside the 9router mode', () => {
  const { container } = render(
    <NineRouterUsageChip
      sessions={[{ account: { kind: 'account', key: 'system' } }]}
      reading={null}
    />
  )
  expect(container.firstChild).toBeNull()
})

it('summarizes accounts on the bar and lists them with 5h, weekly, agents and status', () => {
  const account = (id: string, label: string, status: 'ok' | 'limitado', w5: number | null) => ({
    id,
    provider: 'claude',
    label,
    window5h: w5 === null ? null : { usedPercent: w5, resetAt: '2099-01-01T00:00:00Z' },
    window7d: null,
    activeAgents: 2,
    status
  })
  render(
    <NineRouterAccountsCard
      accounts={[account('a', 'Beyond', 'ok', 12), account('b', 'Codex', 'limitado', null)]}
      maxUtilization={75}
      now={Date.parse('2098-12-30T00:00:00Z')}
    />
  )
  expect(screen.getByText('ceiling 75%')).toBeTruthy()
  expect(screen.getByText('12%', { exact: false })).toBeTruthy()
  expect(screen.getAllByText('—')).toHaveLength(3)
  expect(screen.getByText('limited')).toBeTruthy()
})
