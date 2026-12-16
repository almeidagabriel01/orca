// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import type { PublicKnownRuntimeEnvironment } from '../../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import { AllHostCards } from './resource-all-host-cards'
import { unsampledHostSummary, type ResourceHostSummary } from './resource-host-summary'

const statuses = new Map<string, unknown>()

vi.mock('../../host-connections/use-runtime-host-resources', () => ({
  useRuntimeHostResources: (_open: boolean, id: string) => ({
    result: statuses.get(id) ?? null,
    refresh: () => {}
  })
}))

vi.mock('../use-resource-memory-snapshot', () => ({
  RESOURCE_POLL_MS: 2_000,
  useResourceMemorySnapshot: () => async () => {}
}))
const inventory = { sessionInventory: { sessions: [] } }
vi.mock('../inventory/use-resource-session-inventory', () => ({
  useResourceSessionInventory: () => inventory
}))

// Card markup has its own tests; this one is about which machines are listed, and in what order.
vi.mock('./resource-usage-hosts-summary', () => ({
  ShownHostCard: ({ hosts }: { hosts: readonly ResourceHostSummary[] }) => (
    <ul>
      {hosts.map((host) => (
        <li key={host.id}>{`${host.label}|${host.notice ?? 'ok'}`}</li>
      ))}
    </ul>
  )
}))

afterEach(() => {
  cleanup()
  statuses.clear()
})

const environment = (id: string): PublicKnownRuntimeEnvironment => ({
  id,
  name: id,
  createdAt: 1,
  updatedAt: 1,
  pairingRevision: 1,
  lastUsedAt: null,
  runtimeId: null,
  endpoints: [],
  preferredEndpointId: 'ws'
})

function mount(
  servers: string[],
  chosen: ResourceHostSummary[],
  shownServer: string | null,
  downNotice?: string
): string[] {
  useAppStore.setState({
    runtimeEnvironments: servers.map(environment)
  })
  render(
    <AllHostCards
      chosen={chosen}
      active
      serverEnvironmentId={shownServer}
      serverLabel={shownServer}
      serverDownNotice={downNotice}
      localLabel="laptop"
    />
  )
  return screen.queryAllByRole('listitem').map((item) => item.textContent ?? '')
}

const card = (id: string, label: string) => unsampledHostSummary(id, label, null)

describe('AllHostCards', () => {
  it('keeps this computer on top and servers as paired, whatever is chosen', () => {
    const order = ['laptop|ok', 'vps|ok', 'box|ok']
    expect(mount(['vps', 'box'], [card('local', 'laptop')], null)).toEqual(order)
    cleanup()
    expect(mount(['vps', 'box'], [card('box', 'box')], 'box')).toEqual(order)
  })

  it('keeps a down or unanswered chosen machine in its place', () => {
    expect(mount(['vps', 'box'], [], 'box', 'box is down')).toEqual([
      'laptop|ok',
      'vps|ok',
      'box|box is down'
    ])
    cleanup()
    expect(mount(['vps'], [], 'vps')).toEqual(['laptop|ok', 'vps|ok'])
    cleanup()
    expect(mount(['vps'], [], null)).toEqual(['laptop|ok', 'vps|ok'])
  })

  it('keeps the chosen machine when another one is down', () => {
    statuses.set('vps', { status: 'unreachable' })
    expect(mount(['vps'], [card('local', 'laptop')], null)).toEqual([
      'laptop|ok',
      "vps|Couldn't reach vps; its resources are unknown."
    ])
  })

  it('lists one machine as before', () => {
    expect(mount([], [card('local', 'laptop')], null)).toEqual(['laptop|ok'])
  })
})
