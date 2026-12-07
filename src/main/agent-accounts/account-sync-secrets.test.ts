import { mkdtempSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  CLAUDE_SYSTEM_DEFAULT_SYNC_ID,
  hasClaudeRefreshToken
} from '../../shared/agent-accounts/account-sync-secrets'
import { createAccountSecretSync } from './account-sync-secrets'

const claude = (
  expiresAt: number,
  refresh: string | null = 'r',
  identity?: { accountUuid?: string; organizationUuid?: string }
): string =>
  JSON.stringify({
    claudeAiOauth: {
      accessToken: `tok-${expiresAt}`,
      ...(refresh ? { refreshToken: refresh, refreshTokenExpiresAt: expiresAt + 1000 } : {}),
      expiresAt,
      ...identity
    }
  })

function setup(
  opts: {
    keychain?: Map<string | undefined, string>
    writableKeychain?: boolean
    keychainFails?: boolean
    refreshClaudeAccount?: (home: string) => Promise<void>
    now?: () => number
  } = {}
) {
  const root = mkdtempSync(join(tmpdir(), 'acct-sync-'))
  const homes = {
    sys: join(root, 'claude-sys'),
    c1: join(root, 'claude1'),
    x1: join(root, 'codex1')
  }
  mkdirSync(homes.sys)
  mkdirSync(homes.c1)
  mkdirSync(homes.x1)
  const kc = opts.keychain
  const sync = createAccountSecretSync({
    listAccounts: () => [
      { provider: 'claude', id: CLAUDE_SYSTEM_DEFAULT_SYNC_ID },
      { provider: 'claude', id: 'c1' },
      { provider: 'codex', id: 'x1' }
    ],
    claudeHome: (id) => (id === CLAUDE_SYSTEM_DEFAULT_SYNC_ID ? homes.sys : homes.c1),
    codexHome: () => homes.x1,
    readClaudeKeychain: kc ? async (dir) => kc.get(dir) ?? null : null,
    writeClaudeKeychain:
      kc && opts.writableKeychain
        ? async (dir, contents) => {
            if (opts.keychainFails) {
              throw new Error('locked')
            }
            kc.set(dir, contents)
          }
        : null,
    refreshClaudeAccount: opts.refreshClaudeAccount ?? null,
    now: opts.now
  })
  return { homes, sync, kc }
}

describe('account secret sync', () => {
  it('reads the Keychain on macOS and files elsewhere', async () => {
    const kc = new Map<string | undefined, string>()
    const mac = setup({ keychain: kc })
    kc.set(undefined, claude(600))
    kc.set(mac.homes.c1, claude(500))
    expect((await mac.sync.collect()).secrets).toMatchObject([
      { provider: 'claude', accountId: CLAUDE_SYSTEM_DEFAULT_SYNC_ID, updatedAt: 600 },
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

  it('writes access-only Claude tokens to macOS Keychain for system and managed accounts', async () => {
    const kc = new Map<string | undefined, string>([
      [undefined, claude(500, 'stale-rt', { organizationUuid: 'org-proops' })]
    ])
    const mac = setup({ keychain: kc, writableKeychain: true })
    const out = await mac.sync.apply({
      version: 1,
      role: 'follower',
      secrets: [
        {
          provider: 'claude',
          accountId: CLAUDE_SYSTEM_DEFAULT_SYNC_ID,
          contents: claude(2000, 'owner-rt', { organizationUuid: 'org-proops' }),
          updatedAt: 2000
        },
        {
          provider: 'claude',
          accountId: 'c1',
          contents: claude(3000, 'owner-rt-2'),
          updatedAt: 3000
        }
      ]
    })
    expect(out.map((o) => o.status)).toEqual(['written', 'written'])
    expect(hasClaudeRefreshToken(kc.get(undefined)!)).toBe(false)
    expect(hasClaudeRefreshToken(kc.get(mac.homes.c1)!)).toBe(false)
    expect(JSON.parse(kc.get(undefined)!).claudeAiOauth.accessToken).toBe('tok-2000')
  })

  it('sheds follower refreshToken once owner confirms same freshness and blocks system identity mismatch', async () => {
    const { homes, sync } = setup()
    const sysFile = join(homes.sys, '.credentials.json')
    writeFileSync(sysFile, claude(1500, 'local-rt', { organizationUuid: 'org-proops' }), {
      mode: 0o600
    })
    const mismatch = await sync.apply({
      version: 1,
      role: 'follower',
      secrets: [
        {
          provider: 'claude',
          accountId: CLAUDE_SYSTEM_DEFAULT_SYNC_ID,
          contents: claude(2500, 'other-rt', { organizationUuid: 'org-other' }),
          updatedAt: 2500
        }
      ]
    })
    expect(mismatch[0].status).toBe('identity-mismatch')
    expect(hasClaudeRefreshToken(readFileSync(sysFile, 'utf-8'))).toBe(true)

    const shed = await sync.apply({
      version: 1,
      role: 'follower',
      secrets: [
        {
          provider: 'claude',
          accountId: CLAUDE_SYSTEM_DEFAULT_SYNC_ID,
          contents: claude(1500, 'local-rt', { organizationUuid: 'org-proops' }),
          updatedAt: 1500
        }
      ]
    })
    expect(shed[0].status).toBe('written')
    expect(hasClaudeRefreshToken(readFileSync(sysFile, 'utf-8'))).toBe(false)
  })

  it('refreshes expiring Claude tokens on owner collect only when refreshExpiring is set', async () => {
    const refresh = vi.fn(async (home: string) => {
      writeFileSync(join(home, '.credentials.json'), claude(9_000_000, 'rt-new'), { mode: 0o600 })
    })
    const { homes, sync } = setup({ refreshClaudeAccount: refresh, now: () => 1_000_000 })
    writeFileSync(join(homes.c1, '.credentials.json'), claude(1_200_000, 'rt-old'), { mode: 0o600 })

    const plain = await sync.collect()
    expect(refresh).not.toHaveBeenCalled()
    expect(plain.secrets[0].updatedAt).toBe(1_200_000)

    const refreshed = await sync.collect({ refreshExpiring: true })
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(refreshed.secrets[0].updatedAt).toBe(9_000_000)

    await sync.collect({ refreshExpiring: true })
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('rejects unknown accounts, non-JSON, and locked or read-only Keychain hosts', async () => {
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
    const mac = setup({ keychain: new Map(), writableKeychain: true, keychainFails: true })
    const res = await mac.sync.apply({
      version: 1,
      secrets: [{ provider: 'claude', accountId: 'c1', contents: claude(1), updatedAt: 1 }]
    })
    expect(res[0].status).toBe('unsupported')
  })
})
