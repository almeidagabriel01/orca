import { afterEach, describe, expect, it, vi } from 'vitest'

const isMacReachable = vi.fn(async () => true)
vi.mock('../../../../job-scheduler/queue-instance', () => ({
  getQueueService: () => ({ isMacReachable }),
  getQueueOffloadEnabled: () => true,
  setQueueOffloadEnabled: (enabled: boolean) => enabled
}))

import { QUEUE_METHODS } from './queue'

const platform = process.platform
const getOffload = async (os: NodeJS.Platform): Promise<unknown> => {
  Object.defineProperty(process, 'platform', { value: os })
  const method = QUEUE_METHODS.find((entry) => entry.name === 'queue.getOffload')
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the handler only calls requireStore.
  return method?.handler({}, {
    runtime: { parts: { host: { requireStore: () => ({}) } } }
  } as never)
}

afterEach(() => {
  Object.defineProperty(process, 'platform', { value: platform })
})

describe('queue.getOffload', () => {
  it('tells a Mac it cannot offload and reports no Mac to reach', async () => {
    expect(await getOffload('darwin')).toEqual({
      enabled: true,
      macReachable: false,
      supported: false
    })
    expect(await getOffload('linux')).toEqual({
      enabled: true,
      macReachable: true,
      supported: true
    })
  })
})
