// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import {
  AgentCliUpdateList,
  type AgentCliUpdateGroup,
  type AgentCliUpdateRow
} from './AgentCliUpdateList'

const row = (hostKey: string): AgentCliUpdateRow => ({
  hostKey,
  agent: 'claude',
  update: {
    agent: 'claude',
    installedVersion: '1',
    latestVersion: '2',
    command: 'claude update',
    runnable: true
  },
  run: null
})
const groups = (): AgentCliUpdateGroup[] => [
  { hostKey: '', label: 'Mac', rows: [row('')], status: 'checked' },
  { hostKey: 'vps', label: 'VPS', rows: [row('vps')], status: 'checked' }
]
afterEach(cleanup)

it('groups one provider and updates both hosts', () => {
  const onUpdate = vi.fn()
  render(<AgentCliUpdateList groups={groups()} onUpdate={onUpdate} onUpdateAll={() => {}} />)
  expect(screen.getAllByText('Claude Code')).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: /Update both/ }))
  expect(onUpdate.mock.calls.map(([value]) => value.hostKey)).toEqual(['', 'vps'])
})

it('shows a partial failure alongside the successful host', () => {
  const items = groups()
  items[0] = { ...items[0]!, rows: [], updated: { claude: true } }
  items[1] = {
    ...items[1]!,
    rows: [{ ...row('vps'), run: { phase: 'failed', output: 'failed', finishedAt: 1 } }]
  }
  render(<AgentCliUpdateList groups={items} onUpdate={() => {}} onUpdateAll={() => {}} />)
  expect(screen.getByText('Updated')).toBeTruthy()
  expect(screen.getByRole('button', { name: /Failed/ })).toBeTruthy()
})

it('shows offline hosts without starting stale updates', () => {
  const items = groups()
  items[1] = { ...items[1]!, rows: [], status: 'offline' }
  render(<AgentCliUpdateList groups={items} onUpdate={() => {}} onUpdateAll={() => {}} />)
  expect(screen.getByText('Offline')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Update both/ })).toBeNull()
  expect(screen.getByText('VPS')).toBeTruthy()
})
