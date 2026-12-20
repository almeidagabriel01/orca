// @vitest-environment happy-dom
// A paired server must not read as unreachable on the panel's first open: a failure another caller
// cached before the connection was up is no attempt, and one miss is not proof.
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { RUNTIME_PROTOCOL_VERSION } from '../../../../../shared/remote-runtime/protocol/protocol-version'
import {
  clearRuntimeCompatibilityCache,
  runtimeCompatibilityChecks
} from '@/runtime/rpc/compatibility/runtime-compatibility-cache'
import { ensureRuntimeEnvironmentCompatible } from '@/runtime/rpc/compatibility/runtime-compatibility-probe'
import { useRuntimeHostResources } from './use-runtime-host-resources'

vi.mock('@/runtime/hosts/relayed-wsl-hosts/relayed-wsl-host-catalog', () => ({
  relistRelayedWslHostAfterRefusal: vi.fn(),
  relistRelayedWslHostAfterWake: vi.fn()
}))

const POLL_MS = 1_000
const usage = { cpu: 1, memory: 1_000 }
const memoryReply = {
  app: { ...usage, main: usage, renderer: usage, other: usage },
  host: { totalMemory: 64_000 },
  worktrees: []
}

let up = true
let sent: string[] = []

beforeEach(() => {
  vi.useFakeTimers()
  up = true
  sent = []
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      runtimeEnvironments: {
        call: async ({ method }: { method: string }) => {
          sent.push(method)
          if (!up) {
            return {
              id: method,
              ok: false,
              error: { code: 'remote_runtime_unavailable', message: 'down' },
              _meta: { runtimeId: 'vps' }
            }
          }
          return {
            id: method,
            ok: true,
            result:
              method === 'status.get'
                ? { runtimeId: 'vps-runtime', protocolVersion: RUNTIME_PROTOCOL_VERSION }
                : memoryReply,
            _meta: { runtimeId: 'vps-runtime' }
          }
        }
      }
    }
  })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  clearRuntimeCompatibilityCache()
})

function mount() {
  const seen: (string | null)[] = []
  const hook = renderHook(() => {
    const value = useRuntimeHostResources(true, 'vps', POLL_MS)
    seen.push(value.result?.status ?? null)
    return value
  })
  return { hook, seen }
}

const tick = (ms = POLL_MS) => act(() => vi.advanceTimersByTimeAsync(ms))

it('asks the server on first open instead of replaying a failure cached before it was up', async () => {
  up = false
  await expect(ensureRuntimeEnvironmentCompatible('vps')).rejects.toBeTruthy()
  expect(runtimeCompatibilityChecks.get('vps')?.failedAt).not.toBeNull()
  up = true
  sent = []
  const { hook, seen } = mount()
  await tick(0)
  expect(sent).toContain('status.get')
  expect(hook.result.current.result?.status).toBe('sampled')
  expect(seen).not.toContain('unreachable')
})

it('shows loading, not a failure, while the connection is still coming up', async () => {
  up = false
  const { hook, seen } = mount()
  await tick(0)
  expect(hook.result.current.result).toBeNull()
  up = true
  await tick()
  expect(hook.result.current.result?.status).toBe('sampled')
  expect(seen).not.toContain('unreachable')
})

it('reads as unreachable only after real attempts fail, and recovers on reconnect', async () => {
  up = false
  const { hook } = mount()
  await tick(0)
  expect(hook.result.current.result).toBeNull()
  await tick()
  expect(hook.result.current.result?.status).toBe('unreachable')
  expect(sent.filter((method) => method === 'status.get').length).toBeGreaterThanOrEqual(2)
  up = true
  act(() => hook.result.current.refresh())
  await tick(0)
  expect(hook.result.current.result?.status).toBe('sampled')
})
