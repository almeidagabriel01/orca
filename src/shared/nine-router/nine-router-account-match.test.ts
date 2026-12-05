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

it('matches a unique normalized prefix or containing label', () => {
  const m = matchNineRouterAccounts(
    [
      { key: 'gaps', provider: 'claude', label: 'GapsGames gratis' },
      { key: 'proops', provider: 'claude', label: 'ProOps (System default)' }
    ],
    [acc('g', 'claude', 'GapsGames'), acc('p', 'claude', 'ProOps')]
  )
  expect([...m].map(([key, account]) => [key, account.id])).toEqual([
    ['gaps', 'g'],
    ['proops', 'p']
  ])
})

it('does not infer a containment match when either side is ambiguous', () => {
  const m = matchNineRouterAccounts(
    [{ key: 'gaps', provider: 'claude', label: 'Gaps' }],
    [acc('g1', 'claude', 'GapsGames'), acc('g2', 'claude', 'GapsTools')]
  )
  expect(m.size).toBe(0)
})

it('honors an explicit provider-scoped alias without relaxing providers', () => {
  const m = matchNineRouterAccounts(
    [
      { key: 'c', provider: 'claude', label: 'Personal Claude', aliasKey: 'claude:one' },
      { key: 'x', provider: 'codex', label: 'Personal Codex', aliasKey: 'codex:one' }
    ],
    [acc('router-claude', 'claude', 'GapsGames'), acc('router-codex', 'codex', 'GapsGames Codex')],
    { 'claude:one': 'router-claude', 'codex:one': 'router-claude' }
  )
  expect([...m].map(([key, account]) => [key, account.id])).toEqual([['c', 'router-claude']])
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
