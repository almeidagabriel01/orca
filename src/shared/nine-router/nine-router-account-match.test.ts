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
  expect(normalizeNineRouterLabel(' Glow-Grove_ÁÇ ')).toBe('glowgroveac')
})

it('matches by provider and unique normalized name', () => {
  const m = matchNineRouterAccounts(
    [
      { key: 'c1', provider: 'claude', label: 'borage' },
      { key: 'c2', provider: 'claude', label: 'Glow Grove' },
      { key: 'x1', provider: 'codex', label: 'Borage' }
    ],
    [acc('r1', 'claude', 'Borage'), acc('r2', 'claude', 'GlowGrove'), acc('r3', 'codex', 'Other')]
  )
  expect([...m].map(([k, a]) => [k, a.id])).toEqual([
    ['c1', 'r1'],
    ['c2', 'r2']
  ])
})

it('matches a unique normalized prefix or containing label', () => {
  const m = matchNineRouterAccounts(
    [
      { key: 'glow', provider: 'claude', label: 'GlowGrove gratis' },
      { key: 'pallas', provider: 'claude', label: 'Pallas (System default)' }
    ],
    [acc('g', 'claude', 'GlowGrove'), acc('p', 'claude', 'Pallas')]
  )
  expect([...m].map(([key, account]) => [key, account.id])).toEqual([
    ['glow', 'g'],
    ['pallas', 'p']
  ])
})

it('does not infer a containment match when either side is ambiguous', () => {
  const m = matchNineRouterAccounts(
    [{ key: 'glow', provider: 'claude', label: 'Glow' }],
    [acc('g1', 'claude', 'GlowGrove'), acc('g2', 'claude', 'GlowTools')]
  )
  expect(m.size).toBe(0)
})

it('honors an explicit provider-scoped alias without relaxing providers', () => {
  const m = matchNineRouterAccounts(
    [
      { key: 'c', provider: 'claude', label: 'Personal Claude', aliasKey: 'claude:one' },
      { key: 'x', provider: 'codex', label: 'Personal Codex', aliasKey: 'codex:one' }
    ],
    [acc('router-claude', 'claude', 'GlowGrove'), acc('router-codex', 'codex', 'GlowGrove Codex')],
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
