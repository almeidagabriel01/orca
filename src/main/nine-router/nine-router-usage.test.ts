import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NINE_ROUTER_UNREACHABLE } from '../../shared/nine-router/nine-router-contract'
import { readNineRouterUsage } from './nine-router-usage'

const readProviders = vi.hoisted(() => vi.fn())
vi.mock('../foreign-sqlite-readers/nine-router-usage-spawn', () => ({
  readNineRouterUsageProviders: readProviders
}))

const summary = vi.hoisted(() => vi.fn())
vi.mock('./nine-router-summary', () => ({ fetchNineRouterSummary: summary }))
vi.mock('./nine-router-launch', () => ({
  readNineRouterKeyFile: async () => 'k'
}))

const NOW = new Date('2026-12-04T12:00:00Z')

describe('readNineRouterUsage', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    readProviders.mockReset()
    summary.mockReset()
  })

  it('is unreachable when the router does not answer', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('refused')))
    expect(await readNineRouterUsage('http://r', '/home/x', NOW)).toEqual(NINE_ROUTER_UNREACHABLE)
    expect(readProviders).not.toHaveBeenCalled()
  })

  it('reads the database off the main thread once the router answers', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 200 }))
    summary.mockResolvedValue(null)
    readProviders.mockResolvedValue([])
    expect(await readNineRouterUsage('http://r', '/home/x', NOW)).toEqual({
      reachable: true,
      providers: [],
      accounts: [],
      maxUtilization: null
    })
    expect(readProviders).toHaveBeenCalledWith(
      join('/home/x', '.9router/db/data.sqlite'),
      NOW.getTime()
    )
  })

  it('prefers the per-account summary and skips the database', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 200 }))
    summary.mockResolvedValue({ accounts: [], maxUtilization: 75 })
    expect(await readNineRouterUsage('http://r', '/home/x', NOW)).toEqual({
      reachable: true,
      providers: [],
      accounts: [],
      maxUtilization: 75
    })
    expect(summary).toHaveBeenCalledWith('k', 'http://r')
    expect(readProviders).not.toHaveBeenCalled()
  })
})
