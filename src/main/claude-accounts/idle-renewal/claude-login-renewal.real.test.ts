import { createHash } from 'node:crypto'
import { copyFile, chmod, readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { runClaude } from './claude-idle-renewal-host'
import { isClaudeLoginInUse } from './claude-login-processes'
import { createClaudeLoginRenewal } from './claude-login-renewal'

// Manual, real renewal of one saved account: set CLAUDE_RENEWAL_REAL_HOME to its config dir.
// Needs a lapsed token and no Claude running on it. Prints hashes only.
const home = process.env.CLAUDE_RENEWAL_REAL_HOME

it.skipIf(!home)(
  'renews the real lapsed login',
  async () => {
    const dir = home ?? ''
    const file = join(dir, '.credentials.json')
    const read = async () => {
      const oauth = JSON.parse(await readFile(file, 'utf8')).claudeAiOauth
      return {
        access: createHash('sha256').update(oauth.accessToken).digest('hex').slice(0, 6),
        // ast-grep-ignore: test-no-wall-clock -- manual real-account run reports the live token lifetime
        hoursLeft: (oauth.expiresAt - Date.now()) / 3_600_000
      }
    }
    // Kept beside the login on purpose: remove it once the account is confirmed signed in.
    const backup = `${file}.before-real-test`
    await copyFile(file, backup)
    await chmod(backup, 0o600)
    const before = await read()
    const outcome = await createClaudeLoginRenewal({
      enabled: () => true,
      isLoginInUse: isClaudeLoginInUse,
      runClaude
    }).renew(dir)
    const after = await read()
    console.log({ outcome, before, after })

    expect(outcome).toBe('renewed')
    expect(after.access).not.toBe(before.access)
    expect((await stat(file)).mode & 0o777).toBe(0o600)
    expect(await readdir(dir)).not.toContain('.credentials.json.orca-renewal')
  },
  120_000
)
