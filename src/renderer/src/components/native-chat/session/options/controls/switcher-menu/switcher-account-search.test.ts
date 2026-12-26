import { expect, it } from 'vitest'
import type { SwitchRow } from '../../../../composer/controls/native-chat-agent-switch-rows'
import { searchSwitcherAccounts } from './switcher-account-search'

const row = (agent: string, label: string, detail?: string): SwitchRow => ({
  value: `${agent}:${label}`,
  agent,
  group: 'agent',
  label,
  ...(detail ? { detail } : {}),
  description: 'In use',
  disabled: false,
  destination: label,
  target: { agent }
})
const accounts = [
  { agent: { label: 'Claude' }, row: row('claude', 'Personal', 'me@example.com') },
  { agent: { label: 'Claude' }, row: row('claude', 'Work') },
  { agent: { label: 'Codex' }, row: row('codex', 'Personal') }
]
const found = (query: string) =>
  searchSwitcherAccounts(accounts, query).map(({ agent, row: { label } }) => [agent.label, label])

it("picks the named agent's account when two agents have one of the same name", () => {
  expect(found('person')).toEqual([
    ['Claude', 'Personal'],
    ['Codex', 'Personal']
  ])
  expect(found('codex person')).toEqual([['Codex', 'Personal']])
  expect(found('me@ex')).toEqual([['Claude', 'Personal']])
})

it("finds an account whose own name is part of its agent's", () => {
  const dev = [{ agent: { label: 'Devin' }, row: row('devin', 'Dev') }]
  expect(searchSwitcherAccounts(dev, 'dev')).toEqual(dev)
})

it('lists no account for an agent name alone, a state word or an empty search', () => {
  expect([found('codex'), found('in use'), found(' ')]).toEqual([[], [], []])
})
