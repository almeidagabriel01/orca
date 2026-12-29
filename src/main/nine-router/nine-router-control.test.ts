import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { changeNineRouter, readNineRouterStatus } from './nine-router-control'

const BASE = 'http://127.0.0.1:20128'
const home = mkdtempSync(join(tmpdir(), 'orca-9router-control-'))
mkdirSync(join(home, '.9router'))
writeFileSync(join(home, '.9router', 'api-key'), 'fake-key\n')

const answer = (status: number, body: unknown) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }))

afterEach(() => vi.restoreAllMocks())
process.on('exit', () => rmSync(home, { recursive: true, force: true }))

describe('9router Orca API', () => {
  it('passes on only the documented fields and sends the key only as a header', async () => {
    const fetch = answer(200, {
      version: 1,
      autoModel: true,
      strategy: 'drain',
      accounts: [
        {
          id: 'a',
          provider: 'claude',
          name: 'A',
          active: true,
          usage5h: 140,
          usage7d: null,
          accessToken: 'secret',
          email: 'a@example.com',
          agents: [{ sessionId: 's', model: 'm', effort: null, since: '2026-01-01T00:00:00Z' }, {}]
        },
        { id: 'b', provider: 'other', active: true }
      ]
    })
    const status = await readNineRouterStatus(BASE, home)
    expect(status?.accounts).toEqual([
      {
        id: 'a',
        provider: 'claude',
        name: 'A',
        active: true,
        usage5h: 100,
        usage7d: null,
        resets5h: null,
        resets7d: null,
        agents: [{ sessionId: 's', model: 'm', effort: null, since: '2026-01-01T00:00:00Z' }]
      }
    ])
    expect(fetch).toHaveBeenCalledWith(
      `${BASE}/api/orca/status`,
      expect.objectContaining({ headers: { Authorization: 'Bearer fake-key' } })
    )
  })

  it('reports an older server or another version as no status', async () => {
    answer(404, {})
    expect(await readNineRouterStatus(BASE, home)).toBeNull()
    answer(200, { version: 2, autoModel: true, strategy: 'spread', accounts: [] })
    expect(await readNineRouterStatus(BASE, home)).toBeNull()
  })

  it('tells the last active account apart from any other refusal', async () => {
    answer(409, { error: 'last_active_account' })
    expect(await changeNineRouter(BASE, 'accounts/a', { active: false }, home)).toEqual({
      ok: false,
      error: 'last_active_account'
    })
    answer(403, {})
    expect(await changeNineRouter(BASE, 'settings', { autoModel: true }, home)).toEqual({
      ok: false,
      error: 'unavailable'
    })
  })

  it('never calls out without a key', async () => {
    const fetch = answer(200, {})
    expect(await readNineRouterStatus(BASE, join(home, 'none'))).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })
})
