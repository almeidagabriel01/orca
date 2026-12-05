// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { NineRouterUsageChip, NineRouterUsageView } from './NineRouterUsageChip'

afterEach(cleanup)

it('shows per-provider use and a limited marker', () => {
  render(
    <NineRouterUsageView
      usage={{
        reachable: true,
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
  render(<NineRouterUsageView usage={{ reachable: false, providers: [] }} />)
  expect(screen.getByText('unreachable')).toBeTruthy()
})

it('renders nothing and reads nothing outside the 9router mode', () => {
  const { container } = render(
    <NineRouterUsageChip sessions={[{ account: { kind: 'account', key: 'system' } }]} />
  )
  expect(container.firstChild).toBeNull()
})
