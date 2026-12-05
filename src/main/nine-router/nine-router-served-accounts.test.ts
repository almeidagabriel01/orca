import { beforeEach, expect, it } from 'vitest'
import type { NineRouterAccount } from '../../shared/nine-router/nine-router-contract'
import {
  claudeAccountIdsServedByNineRouter,
  forgetNineRouterServed,
  recordNineRouterServed
} from './nine-router-served-accounts'

const acc = (label: string, windowed: boolean): NineRouterAccount => ({
  id: label,
  provider: 'claude',
  label,
  window5h: windowed ? { usedPercent: 1, resetAt: null } : null,
  window7d: null,
  activeAgents: 0,
  status: 'ok'
})
const mine = [
  { id: 'a', label: 'Beyond' },
  { id: 'b', label: 'Other' }
]

beforeEach(forgetNineRouterServed)

it('serves only matched accounts that carry windows, while fresh', () => {
  recordNineRouterServed([acc('beyond', true), acc('Other', false)], 1000, 500)
  expect([...claudeAccountIdsServedByNineRouter(mine, 1200)]).toEqual(['a'])
})

it('stops serving once the summary is stale or forgotten', () => {
  recordNineRouterServed([acc('Beyond', true)], 1000, 500)
  expect(claudeAccountIdsServedByNineRouter(mine, 1500).size).toBe(0)
  recordNineRouterServed([acc('Beyond', true)], 1000, 500)
  forgetNineRouterServed()
  expect(claudeAccountIdsServedByNineRouter(mine, 1100).size).toBe(0)
})

it('uses the saved alias when the account labels differ', () => {
  recordNineRouterServed([acc('GapsGames', true)], 1000, 500)
  expect([
    ...claudeAccountIdsServedByNineRouter([{ id: 'a', label: 'Personal Claude' }], 1200, {
      'claude:a': 'GapsGames'
    })
  ]).toEqual(['a'])
})
