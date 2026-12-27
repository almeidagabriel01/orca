import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cloudAccountKey } from './cloud-account-key'
import { cloudRunAccountProblem } from './cloud-run-account-problem'

let home: string

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'orca-cloud-account-'))
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
  vi.stubEnv('CLAUDE_CONFIG_DIR', undefined)
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

function signIn(dir: string, email: string): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, '.claude.json'),
    JSON.stringify({ oauthAccount: { emailAddress: email, organizationUuid: 'org' } })
  )
}

const keyOf = (email: string) => cloudAccountKey({ email, organizationUuid: 'org' })!

it('lets only the login a run started on touch it', async () => {
  const work = join(home, 'work')
  signIn(home, 'default@example.test')
  signIn(work, 'a@example.test')
  const check = (dir: string | undefined, email: string) =>
    cloudRunAccountProblem(dir, keyOf(email))

  expect(await check(work, 'a@example.test')).toBeNull()
  expect(await check(undefined, 'default@example.test')).toBeNull()
  expect(await check(undefined, 'a@example.test')).toBe('cloud_account_changed')
  signIn(work, 'b@example.test')
  expect(await check(work, 'a@example.test')).toBe('cloud_account_changed')
  writeFileSync(join(work, '.claude.json'), '{ "oauthAccount": ')
  expect(await check(work, 'a@example.test')).toBe('cloud_account_not_connected')
  rmSync(work, { recursive: true })
  expect(await check(work, 'a@example.test')).toBe('cloud_account_not_connected')
})
