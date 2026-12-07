import { describe, expect, it, vi } from 'vitest'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: rpc }))
vi.mock('@/store', () => ({ useAppStore: () => undefined }))

import { loadQueueOffload, saveQueueOffload, useQueueOffloadStore } from './queue-offload-state'

describe('shared offload state', () => {
  it('keeps a toggle over a slower, older read of the same host', async () => {
    let answer: (reply: unknown) => void = () => {}
    rpc.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    rpc.mockResolvedValue({})
    const read = loadQueueOffload('env-vps')
    await saveQueueOffload('env-vps', true)
    answer({ enabled: false })
    await read
    expect(useQueueOffloadStore.getState().byHost['env-vps']?.enabled).toBe(true)
  })
})
