import { expect, it } from 'vitest'
import type { NineRouterAccount } from '../../../../../shared/nine-router/nine-router-contract'
import { buildNineRouterUsageChips, nineRouterAccountReading } from './nine-router-usage-chips'

const account = (over: Partial<NineRouterAccount>): NineRouterAccount => ({
  id: 'a',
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

it('maps the 5h and weekly windows into the reading the bar draws', () => {
  const p = nineRouterAccountReading(account({}), 'claude', 1000)
  expect(p.session).toEqual({
    usedPercent: 3,
    windowMinutes: 300,
    resetsAt: Date.parse('2026-12-05T15:09:59.901Z'),
    resetDescription: null
  })
  expect(p.weekly).toMatchObject({ usedPercent: 94, windowMinutes: 10080, resetsAt: null })
  expect(p.status).toBe('ok')
})

it('reads an account without windows as unavailable', () => {
  const p = nineRouterAccountReading(account({ window5h: null, window7d: null }), 'codex', 1)
  expect(p.status).toBe('unavailable')
})

it('builds one chip per Claude or Codex account and skips other providers', () => {
  const chips = buildNineRouterUsageChips(
    reading([
      account({}),
      account({ id: 'c', provider: 'codex', label: 'Codex', maxUtilization: 60 }),
      account({ id: 'g', provider: 'github', label: 'gh' })
    ]),
    (a, ceiling) => `${a.label}/${ceiling}`
  )
  expect(chips.map((c) => [c.id, c.accountLabel, c.p.provider, c.note])).toEqual([
    ['9router:a', '9r·Beyond', 'claude', 'Beyond/75'],
    ['9router:c', '9r·Codex', 'codex', 'Codex/60']
  ])
  expect(chips[0]?.accountKey).toBe('9router:a')
})

it('builds nothing while 9router is unreachable or unread', () => {
  expect(buildNineRouterUsageChips(null, () => '')).toEqual([])
  expect(buildNineRouterUsageChips(reading([account({})], false), () => '')).toEqual([])
})
