import { mkdtempSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createAccountSecretSync } from './account-sync-secrets'

const claude = (expiresAt: number, refresh = 'r'): string =>
  JSON.stringify({
    claudeAiOauth: { accessToken: 'a', refreshToken: refresh, expiresAt }
  })

function setup(opts: { keychain?: string | null } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'acct-sync-'))
  const homes = { c1: join(root, 'claude1'), x1: join(root, 'codex1') }
  mkdirSync(homes.c1)
  mkdirSync(homes.x1)
  const sync = createAccountSecretSync({
    listAccounts: () => [
      { provider: 'claude', id: 'c1' },
      { provider: 'codex', id: 'x1' }
    ],
    claudeHome: () => homes.c1,
    codexHome: () => homes.x1,
    readClaudeKeychain: opts.keychain === undefined ? null : async () => opts.keychain ?? null
  })
  return { homes, sync }
}

describe('account secret sync', () => {
  it('reads the Keychain on macOS and files elsewhere', async () => {
    const mac = setup({ keychain: claude(500) })
    expect((await mac.sync.collect()).secrets).toMatchObject([
      { provider: 'claude', accountId: 'c1', updatedAt: 500 }
    ])
    const linux = setup()
    writeFileSync(join(linux.homes.c1, '.credentials.json'), claude(700))
    writeFileSync(join(linux.homes.x1, 'auth.json'), '{"last_refresh":"2026-01-01T00:00:00Z"}')
    const { secrets } = await linux.sync.collect()
    expect(secrets.map((s) => s.provider)).toEqual(['claude', 'codex'])
    expect(secrets[1].updatedAt).toBe(Date.parse('2026-01-01T00:00:00Z'))
  })

  it('writes 0600, then reports unchanged, older and rotated tokens', async () => {
    const { homes, sync } = setup()
    const file = join(homes.c1, '.credentials.json')
    const send = (contents: string, updatedAt: number) =>
      sync.apply({
        version: 1,
        secrets: [{ provider: 'claude', accountId: 'c1', contents, updatedAt }]
      })

    expect((await send(claude(1000), 1000))[0].status).toBe('written')
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect((await send(claude(1000), 1000))[0].status).toBe('unchanged')
    expect((await send(claude(900, 'old'), 900))[0].status).toBe('older')
    expect(readFileSync(file, 'utf-8')).toBe(claude(1000))
    expect((await send(claude(2000, 'rotated'), 2000))[0].status).toBe('written')
    expect(readFileSync(file, 'utf-8')).toBe(claude(2000, 'rotated'))
  })

  it('rejects unknown accounts and non-JSON, and never writes Claude into a Keychain host', async () => {
    const { sync } = setup()
    const out = await sync.apply({
      version: 1,
      secrets: [
        { provider: 'codex', accountId: 'nope', contents: '{}', updatedAt: 1 },
        {
          provider: 'codex',
          accountId: 'x1',
          contents: 'not json',
          updatedAt: 1
        }
      ]
    })
    expect(out.map((o) => o.status)).toEqual(['no-account', 'invalid'])
    const mac = setup({ keychain: null })
    const res = await mac.sync.apply({
      version: 1,
      secrets: [{ provider: 'claude', accountId: 'c1', contents: '{}', updatedAt: 1 }]
    })
    expect(res[0].status).toBe('unsupported')
  })
})
