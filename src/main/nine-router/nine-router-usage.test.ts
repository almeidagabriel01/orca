import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readNineRouterUsage } from './nine-router-usage'

const NOW = new Date('2026-12-04T12:00:00Z')

function fixtureHome(): string {
  const home = mkdtempSync(join(tmpdir(), 'nr-test-'))
  mkdirSync(join(home, '.9router/db'), { recursive: true })
  const db = new DatabaseSync(join(home, '.9router/db/data.sqlite'))
  db.exec(`CREATE TABLE providerConnections (id TEXT, provider TEXT, isActive INTEGER, data TEXT);
    CREATE TABLE usageDaily (dateKey TEXT PRIMARY KEY, data TEXT);`)
  const ins = db.prepare('INSERT INTO providerConnections VALUES (?,?,?,?)')
  ins.run(
    '1',
    'claude',
    1,
    JSON.stringify({
      accessToken: 'FAKE',
      rateLimitedUntil: '2026-12-04T15:00:00Z'
    })
  )
  ins.run('2', 'claude', 1, JSON.stringify({ accessToken: 'FAKE' }))
  ins.run('3', 'codex', 1, JSON.stringify({ rateLimitedUntil: '2026-12-04T14:00:00Z' }))
  ins.run('4', 'github', 0, '{}')
  db.prepare('INSERT INTO usageDaily VALUES (?,?)').run(
    '2026-12-04',
    JSON.stringify({
      byProvider: { claude: { promptTokens: 10, completionTokens: 5 } }
    })
  )
  db.close()
  return home
}

describe('readNineRouterUsage', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('is unreachable when the router does not answer', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('refused')))
    expect(await readNineRouterUsage('/nope', NOW)).toEqual({
      reachable: false,
      providers: []
    })
  })

  it('reports active providers with today usage and the reset only when all connections are limited', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 200 }))
    const home = fixtureHome()
    try {
      const usage = await readNineRouterUsage(home, NOW)
      expect(usage.reachable).toBe(true)
      expect(usage.providers).toEqual([
        {
          provider: 'claude',
          name: 'claude',
          used: 15,
          limit: null,
          resetsAt: null
        },
        {
          provider: 'codex',
          name: 'codex',
          used: 0,
          limit: null,
          resetsAt: '2026-12-04T14:00:00Z'
        }
      ])
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
})
