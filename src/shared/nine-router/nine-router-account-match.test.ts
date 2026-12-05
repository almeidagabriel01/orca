import { expect, it } from 'vitest'
import { matchNineRouterAccounts, normalizeNineRouterLabel } from './nine-router-account-match'
import type { NineRouterAccount } from './nine-router-contract'

const acc = (id: string, provider: string, label: string): NineRouterAccount => ({
  id,
  provider,
  label,
  window5h: null,
  window7d: null,
  activeAgents: 0,
  status: 'ok'
})

it('normalizes case, accents, spaces and punctuation', () => {
  expect(normalizeNineRouterLabel(' Gaps-Games_ÁÇ ')).toBe('gapsgamesac')
})

it('matches by provider and unique normalized name', () => {
  const m = matchNineRouterAccounts(
    [
      { key: 'c1', provider: 'claude', label: 'beyond' },
      { key: 'c2', provider: 'claude', label: 'Gaps Games' },
      { key: 'x1', provider: 'codex', label: 'Beyond' }
    ],
    [acc('r1', 'claude', 'Beyond'), acc('r2', 'claude', 'GapsGames'), acc('r3', 'codex', 'Other')]
  )
  expect([...m].map(([k, a]) => [k, a.id])).toEqual([
    ['c1', 'r1'],
    ['c2', 'r2']
  ])
})

it('never matches masked, empty or ambiguous names', () => {
  const m = matchNineRouterAccounts(
    [
      { key: 'a', provider: 'claude', label: 'g***' },
      { key: 'b', provider: 'claude', label: undefined },
      { key: 'c', provider: 'claude', label: 'Dup' },
      { key: 'd', provider: 'claude', label: 'dup' },
      { key: 'e', provider: 'claude', label: 'Solo' }
    ],
    [
      acc('1', 'claude', 'g***'),
      acc('2', 'claude', 'Dup'),
      acc('3', 'claude', 'Solo'),
      acc('4', 'claude', 'solo')
    ]
  )
  expect(m.size).toBe(0)
})
