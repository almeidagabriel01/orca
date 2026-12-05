import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchNineRouterSummary, parseNineRouterSummary } from './nine-router-summary'

const LIVE = {
  generatedAt: '2026-12-05T10:37:06.659Z',
  maxUtilization: 75,
  accounts: [
    {
      id: 'a',
      provider: 'claude',
      label: 'Beyond',
      window5h: { usedPercent: 2, resetAt: '2026-12-05T15:09:59.952Z' },
      window7d: { usedPercent: 94, resetAt: null },
      activeAgents: 2,
      status: 'evitado',
      maxUtilization: 60
    },
    {
      id: 'b',
      provider: 'codex',
      label: 'Codex',
      window5h: null,
      window7d: null,
      activeAgents: 0,
      status: 'limitado'
    }
  ]
}

describe('parseNineRouterSummary', () => {
  it('maps windows, agents, status and the ceiling', () => {
    const parsed = parseNineRouterSummary(LIVE)
    expect(parsed?.maxUtilization).toBe(75)
    expect(parsed?.accounts[0]).toMatchObject({
      label: 'Beyond',
      window5h: { usedPercent: 2, resetAt: '2026-12-05T15:09:59.952Z' },
      window7d: { usedPercent: 94, resetAt: null },
      activeAgents: 2,
      status: 'evitado',
      maxUtilization: 60
    })
    expect(parsed?.accounts[1]).toMatchObject({
      window5h: null,
      window7d: null,
      status: 'limitado'
    })
  })

  it('clamps percent, defaults odd fields and drops rows without id', () => {
    const parsed = parseNineRouterSummary({
      accounts: [
        {
          id: 'x',
          provider: 'claude',
          window5h: { usedPercent: 140 },
          activeAgents: -1,
          status: '?'
        },
        { provider: 'claude' },
        'junk'
      ]
    })
    expect(parsed).toEqual({
      maxUtilization: null,
      accounts: [
        {
          id: 'x',
          provider: 'claude',
          label: 'claude',
          window5h: { usedPercent: 100, resetAt: null },
          window7d: null,
          activeAgents: 0,
          status: 'ok'
        }
      ]
    })
  })

  it('rejects bodies that are not the documented shape', () => {
    expect(parseNineRouterSummary(null)).toBeNull()
    expect(parseNineRouterSummary({ accounts: 'no' })).toBeNull()
  })
})

describe('fetchNineRouterSummary', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('sends the key as a bearer token', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => LIVE })
    vi.stubGlobal('fetch', fetchMock)
    expect((await fetchNineRouterSummary('k', 'http://r'))?.accounts).toHaveLength(2)
    expect(fetchMock.mock.calls[0][0]).toBe('http://r/api/usage/summary')
    expect(fetchMock.mock.calls[0][0]).toBe('http://r/api/usage/summary')
    expect(fetchMock.mock.calls[0][1].headers).toEqual({
      Authorization: 'Bearer k'
    })
  })

  it('is null without a key, on refusal, and on network failure', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false })
    vi.stubGlobal('fetch', fetchMock)
    expect(await fetchNineRouterSummary('', 'http://r')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(await fetchNineRouterSummary('k', 'http://r')).toBeNull()
    fetchMock.mockRejectedValue(new Error('down'))
    expect(await fetchNineRouterSummary('k', 'http://r')).toBeNull()
  })
})
