import { mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { isClaudeLoginInUse } from './claude-login-processes'
import { createClaudeLoginRenewal, type ClaudeLoginRenewalDeps } from './claude-login-renewal'

const NOW = 1_800_000_000_000
const credentials = (name: string, expiresAt: number): string =>
  JSON.stringify({
    claudeAiOauth: { accessToken: `a-${name}`, refreshToken: `r-${name}`, expiresAt }
  })
const lapsed = credentials('old', NOW - 1)
const renewed = credentials('new', NOW + 8 * 3_600_000)

let home: string
let file: string
let clock: number

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'renewal-'))
  file = join(home, '.credentials.json')
  clock = NOW
  await writeFile(file, lapsed, { mode: 0o600 })
})
afterEach(() => rm(home, { recursive: true, force: true }))

function renewal(overrides: Partial<ClaudeLoginRenewalDeps> = {}) {
  const runClaude = vi.fn(async () => {
    await writeFile(file, renewed)
    return { output: 'ok' }
  })
  const deps = {
    enabled: () => true,
    isLoginInUse: async () => false,
    runClaude,
    now: () => clock,
    ...overrides
  }
  return { service: createClaudeLoginRenewal(deps), runClaude: deps.runClaude }
}

it('renews a lapsed idle login and leaves no copy of the old one', async () => {
  const { service } = renewal()
  expect(await service.renew(home)).toBe('renewed')
  expect(await readFile(file, 'utf8')).toBe(renewed)
  expect(await readdir(home)).toEqual(['.credentials.json'])
})

it('keeps the old login on disk, readable only by its user, while Claude runs', async () => {
  const { service } = renewal({
    runClaude: async () => {
      const backup = `${file}.orca-renewal`
      expect(await readFile(backup, 'utf8')).toBe(lapsed)
      expect((await stat(backup)).mode & 0o777).toBe(0o600)
      return { output: '' }
    }
  })
  await service.renew(home)
})

it.each([
  ['a running session', { isLoginInUse: async () => true }, 'in-use'],
  ['the setting off', { enabled: () => false }, 'disabled']
])('does not spend the refresh token with %s', async (_label, overrides, outcome) => {
  const { service, runClaude } = renewal(overrides)
  expect(await service.renew(home)).toBe(outcome)
  expect(runClaude).not.toHaveBeenCalled()
})

it('leaves a login that is not about to expire alone', async () => {
  await writeFile(file, credentials('fine', NOW + 10 * 60_000))
  const { service, runClaude } = renewal()
  expect(await service.renew(home)).toBe('not-due')
  expect(runClaude).not.toHaveBeenCalled()
})

it.each([
  ['API Error: fetch failed', 'network'],
  ['invalid_grant: Refresh token not found', 'refused']
])('keeps the login after "%s" and backs off exponentially', async (output, reason) => {
  const runClaude = vi.fn(async () => ({ output }))
  const { service } = renewal({ runClaude })
  expect(await service.renew(home)).toBe('failed')
  expect(service.failureFor(home)).toBe(reason)
  expect(await readFile(file, 'utf8')).toBe(lapsed)

  clock += 5 * 60_000
  expect(await service.renew(home)).toBe('failed')
  clock += 9 * 60_000
  expect(await service.renew(home)).toBe('backoff')
  clock += 60_000
  expect(await service.renew(home)).toBe('failed')
  expect(runClaude).toHaveBeenCalledTimes(3)
})

it.each([
  ['truncated', '{"claudeAiOauth":'],
  ['signed out', '{}']
])('restores the login a run left %s', async (_label, contents) => {
  const { service } = renewal({
    runClaude: async () => {
      await writeFile(file, contents)
      throw new Error('killed')
    }
  })
  expect(await service.renew(home)).toBe('failed')
  expect(await readFile(file, 'utf8')).toBe(lapsed)
})

it('recovers the backup an interrupted Orca left behind', async () => {
  await writeFile(`${file}.orca-renewal`, lapsed)
  await writeFile(file, '')
  const { service } = renewal()
  expect(await service.renew(home)).toBe('renewed')
})

it('runs Claude once for two simultaneous renewals', async () => {
  const { service, runClaude } = renewal()
  expect(await Promise.all([service.renew(home), service.renew(home)])).toEqual([
    'renewed',
    'renewed'
  ])
  expect(runClaude).toHaveBeenCalledTimes(1)
})

it('counts only Claude processes of this login as a live session', async () => {
  const proc = join(home, 'proc')
  const add = async (pid: string, argv: string[], env: string[], exe?: string) => {
    await mkdir(join(proc, pid), { recursive: true })
    await writeFile(join(proc, pid, 'cmdline'), argv.join('\0'))
    await writeFile(join(proc, pid, 'environ'), env.join('\0'))
    if (exe) {
      await symlink(exe, join(proc, pid, 'exe'))
    }
  }
  await add('1', ['bash'], [`CLAUDE_CONFIG_DIR=${home}`])
  await add('2', ['claude'], ['CLAUDE_CONFIG_DIR=/elsewhere'])
  expect(await isClaudeLoginInUse(home, false, proc)).toBe(false)
  await add('3', ['x'], [`CLAUDE_CONFIG_DIR=${home}`], '/u/.local/share/claude/versions/2.1.0')
  expect(await isClaudeLoginInUse(home, false, proc)).toBe(true)
  await add('4', ['/usr/bin/claude'], [])
  expect(await isClaudeLoginInUse('/system', true, proc)).toBe(true)
  expect(await isClaudeLoginInUse(home, false, join(home, 'missing'))).toBe(true)
})
