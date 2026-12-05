import { expect, it } from 'vitest'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { NineRouterAccount } from '../../../../../shared/nine-router/nine-router-contract'
import { applyNineRouterReadings, withNineRouterWindows } from './nine-router-usage-chips'
import type { UsageRowChip } from './status-bar-usage-chips'

const native = (over: Partial<ProviderRateLimits> = {}): ProviderRateLimits => ({
  provider: 'claude',
  session: { usedPercent: 50, windowMinutes: 300, resetsAt: 1, resetDescription: null },
  weekly: { usedPercent: 60, windowMinutes: 10080, resetsAt: 2, resetDescription: null },
  updatedAt: 5,
  error: null,
  status: 'ok',
  ...over
})

const account = (over: Partial<NineRouterAccount> = {}): NineRouterAccount => ({
  id: 'r1',
  provider: 'claude',
  label: 'Beyond',
  window5h: { usedPercent: 3, resetAt: '2026-12-05T15:09:59.901Z' },
  window7d: { usedPercent: 94, resetAt: null },
  activeAgents: 1,
  status: 'evitado',
  ...over
})

const reading = (accounts: NineRouterAccount[], reachable = true) => ({
  readAt: 1000,
  usage: { reachable, providers: [], accounts, maxUtilization: 75 }
})

const chip = (over: Partial<UsageRowChip> = {}): UsageRowChip => ({
  id: 'claude:1',
  p: native(),
  accountLabel: 'beyond',
  ...over
})

const describe = (a: NineRouterAccount, ceiling: number | null) => `${a.label}/${ceiling}`

it('lays the 9router windows over the native reading', () => {
  const p = withNineRouterWindows(native(), account(), 1000)
  expect(p?.session).toMatchObject({ usedPercent: 3, windowMinutes: 300 })
  expect(p?.weekly).toMatchObject({ usedPercent: 94, windowMinutes: 10080, resetsAt: null })
  expect(p).toMatchObject({ updatedAt: 1000, status: 'ok', error: null })
})

it('keeps a native window the 9router does not carry, and declines with none', () => {
  const p = withNineRouterWindows(native(), account({ window5h: null }), 1)
  expect(p?.session?.usedPercent).toBe(50)
  expect(withNineRouterWindows(native(), account({ window5h: null, window7d: null }), 1)).toBeNull()
})

it('updates the matching existing chip in place and adds none', () => {
  const chips = [chip(), chip({ id: 'claude:2', accountLabel: 'other' })]
  const out = applyNineRouterReadings(chips, reading([account()]), true, describe)
  expect(out).toHaveLength(2)
  expect(out[0]?.p.weekly?.usedPercent).toBe(94)
  expect(out[0]?.note).toBe('Beyond/75')
  expect(out[1]).toBe(chips[1])
})

it('matches a provider chip with no visible label through its match label', () => {
  const out = applyNineRouterReadings(
    [chip({ accountLabel: undefined, matchLabel: 'Beyond' })],
    reading([account()]),
    true,
    describe
  )
  expect(out[0]?.p.weekly?.usedPercent).toBe(94)
  expect(out[0]?.accountLabel).toBeUndefined()
})

it('uses a saved account alias when the chip and 9router labels differ', () => {
  const out = applyNineRouterReadings(
    [chip({ accountKey: 'personal', accountLabel: 'Personal Claude' })],
    reading([account({ id: 'router-gaps', label: 'GapsGames' })]),
    true,
    describe,
    { 'claude:personal': 'router-gaps' }
  )
  expect(out[0]?.p.weekly?.usedPercent).toBe(94)
})

it('falls back to native when off, unreachable, unmatched or windowless', () => {
  const chips = [chip()]
  expect(applyNineRouterReadings(chips, reading([account()]), false, describe)[0]).toBe(chips[0])
  expect(applyNineRouterReadings(chips, reading([account()], false), true, describe)[0]).toBe(
    chips[0]
  )
  expect(applyNineRouterReadings(chips, null, true, describe)[0]).toBe(chips[0])
  expect(
    applyNineRouterReadings(chips, reading([account({ label: 'Else' })]), true, describe)[0]
  ).toBe(chips[0])
  expect(
    applyNineRouterReadings(
      chips,
      reading([account({ window5h: null, window7d: null })]),
      true,
      describe
    )[0]
  ).toBe(chips[0])
})
