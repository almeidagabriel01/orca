import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readNineRouterUsage } from './nine-router-usage'

const readProviders = vi.hoisted(() => vi.fn())
vi.mock('../foreign-sqlite-readers/nine-router-usage-spawn', () => ({
  readNineRouterUsageProviders: readProviders
}))

const NOW = new Date('2026-12-04T12:00:00Z')

describe('readNineRouterUsage', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    readProviders.mockReset()
  })

  it('is unreachable when the router does not answer', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('refused')))
    expect(await readNineRouterUsage('/home/x', NOW)).toEqual({ reachable: false, providers: [] })
    expect(readProviders).not.toHaveBeenCalled()
  })

  it('reads the database off the main thread once the router answers', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 200 }))
    readProviders.mockResolvedValue([])
    expect(await readNineRouterUsage('/home/x', NOW)).toEqual({ reachable: true, providers: [] })
    expect(readProviders).toHaveBeenCalledWith(
      join('/home/x', '.9router/db/data.sqlite'),
      NOW.getTime()
    )
  })
})
