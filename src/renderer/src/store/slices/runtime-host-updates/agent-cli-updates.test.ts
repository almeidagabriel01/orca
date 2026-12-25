import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentCliUpdate } from '../../../../../shared/agent-launch/installation/agent-cli-update'
import type { RuntimeEnvironmentStatus } from '../../../../../shared/remote-runtime/host-status/runtime-host-status'
import { createCompatibleRuntimeStatusResponse } from '@/runtime/rpc/testing/runtime-compatibility-test-fixture'
import { createTestStore } from '../../testing/app-store-test-fixture'
import { agentCliUpdateHostTarget } from './agent-cli-updates'
import { installRemoteAgentCliUpdateChecks } from '@/components/agent-cli-update/use-local-agent-cli-update-check'

const { callRuntimeRpc } = vi.hoisted(() => ({ callRuntimeRpc: vi.fn() }))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc }))
vi.mock('@/runtime/rpc/subscriptions/runtime-rpc-subscribe', () => ({
  subscribeRuntimeRpc: () => new Promise(() => {})
}))

const stale: AgentCliUpdate = {
  agent: 'claude',
  installedVersion: '1.0.0',
  latestVersion: '2.0.0',
  command: 'claude update',
  runnable: true
}

const hostStatus = (): RuntimeEnvironmentStatus => ({
  status: createCompatibleRuntimeStatusResponse().result,
  checkedAt: 1
})

describe('host checks', () => {
  it('keeps successful hosts independent from a failed host', async () => {
    callRuntimeRpc.mockReset()
    callRuntimeRpc.mockImplementation((target: { environmentId: string }) =>
      target.environmentId === 'failure'
        ? Promise.reject(new Error('unavailable'))
        : Promise.resolve({ updates: [stale] })
    )
    const store = createTestStore()
    store.setState({
      runtimeStatusByEnvironmentId: new Map([
        ['success', hostStatus()],
        ['failure', hostStatus()]
      ])
    })
    await Promise.all([
      store.getState().checkAgentCliUpdates(agentCliUpdateHostTarget('success')),
      store.getState().checkAgentCliUpdates(agentCliUpdateHostTarget('failure'))
    ])
    expect(store.getState().hostStatus.success?.state).toBe('checked')
    expect(store.getState().hostStatus.failure?.state).toBe('unknown')
    expect(store.getState().agentCliUpdates.get('success')?.updates).toEqual([stale])
  })
})

describe('connected host checks', () => {
  beforeEach(() => {
    callRuntimeRpc.mockReset()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2030-01-01'))
  })
  afterEach(() => vi.useRealTimers())

  it('checks a connected host on installation and again on reconnection after the interval', async () => {
    callRuntimeRpc.mockResolvedValue({ updates: [stale] })
    const store = createTestStore()
    store.setState({ runtimeStatusByEnvironmentId: new Map([['init-reconnect', hostStatus()]]) })
    const stop = installRemoteAgentCliUpdateChecks(store)
    await store.getState().checkAgentCliUpdates(agentCliUpdateHostTarget('init-reconnect'))
    expect(callRuntimeRpc).toHaveBeenCalledTimes(1)
    store.setState({
      runtimeStatusByEnvironmentId: new Map([['init-reconnect', { status: null, checkedAt: 1 }]])
    })
    expect(store.getState().hostStatus['init-reconnect'].state).toBe('offline')
    vi.setSystemTime(Date.now() + 10 * 60_000)
    store.setState({ runtimeStatusByEnvironmentId: new Map([['init-reconnect', hostStatus()]]) })
    await store.getState().checkAgentCliUpdates(agentCliUpdateHostTarget('init-reconnect'))
    expect(callRuntimeRpc).toHaveBeenCalledTimes(2)
    expect(store.getState().hostStatus['init-reconnect'].state).toBe('checked')
    stop()
  })

  it('ignores an answer after disconnection and checks again on reconnection', async () => {
    let answer: (value: unknown) => void = () => {}
    callRuntimeRpc.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve
        })
    )
    callRuntimeRpc.mockResolvedValue({ updates: [] })
    const store = createTestStore()
    store.setState({ runtimeStatusByEnvironmentId: new Map([['race-host', hostStatus()]]) })
    const stop = installRemoteAgentCliUpdateChecks(store)
    store.setState({
      runtimeStatusByEnvironmentId: new Map([['race-host', { status: null, checkedAt: 1 }]])
    })
    answer({ updates: [stale] })
    await Promise.resolve()
    await Promise.resolve()
    expect(store.getState().hostStatus['race-host'].state).toBe('offline')
    expect(store.getState().agentCliUpdates.get('race-host')).toBeUndefined()
    store.setState({ runtimeStatusByEnvironmentId: new Map([['race-host', hostStatus()]]) })
    await store.getState().checkAgentCliUpdates(agentCliUpdateHostTarget('race-host'))
    expect(callRuntimeRpc).toHaveBeenCalledTimes(2)
    expect(store.getState().hostStatus['race-host'].state).toBe('checked')
    stop()
  })
})
