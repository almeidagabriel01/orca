import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  claudeSecretNeedsRefresh,
  hasClaudeRefreshToken,
  isValidSecretContents
} from '../../../shared/agent-accounts/account-sync-secrets'

export type ClaudeRenewalFailure = 'network' | 'refused' | 'other'
export type ClaudeRenewalOutcome =
  | 'not-due'
  | 'disabled'
  | 'in-use'
  | 'backoff'
  | 'renewed'
  | 'failed'

export type ClaudeLoginRenewalDeps = {
  enabled(): boolean
  isLoginInUse(home: string, systemDefault: boolean): Promise<boolean>
  /** Runs Claude Code on this login, so the CLI itself rotates and stores the token. */
  runClaude(home: string, systemDefault: boolean): Promise<{ output: string }>
  now?: () => number
}

const FIRST_RETRY_MS = 5 * 60_000
const MAX_RETRY_MS = 6 * 60 * 60_000
const BACKUP_SUFFIX = '.orca-renewal'

const readText = (path: string): Promise<string | null> => readFile(path, 'utf8').catch(() => null)

const isUsable = (contents: string | null): contents is string =>
  contents !== null && isValidSecretContents(contents) && hasClaudeRefreshToken(contents)

// Linux only (the renewal never runs elsewhere), so a 0600 staged file and a rename are atomic.
async function writeCredentials(path: string, contents: string): Promise<void> {
  const staged = `${path}.${process.pid}.orca-tmp`
  await writeFile(staged, contents, { mode: 0o600 })
  await rename(staged, path)
}

// The output is classified and dropped; it is never logged.
function classifyFailure(output: string): ClaudeRenewalFailure {
  if (/invalid_grant|revoked|\b40[13]\b|log ?in|authenticat/i.test(output)) {
    return 'refused'
  }
  return /ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|network|fetch failed|connection error/i.test(output)
    ? 'network'
    : 'other'
}

/** Renews lapsed Claude logins nobody is running, one attempt per login at a time. */
export function createClaudeLoginRenewal(deps: ClaudeLoginRenewalDeps) {
  const now = deps.now ?? Date.now
  const inFlight = new Map<string, Promise<ClaudeRenewalOutcome>>()
  const failures = new Map<
    string,
    { reason: ClaudeRenewalFailure; count: number; retryAt: number; credentials: string }
  >()

  async function attempt(home: string, systemDefault: boolean): Promise<ClaudeRenewalOutcome> {
    const file = join(home, '.credentials.json')
    const backup = `${file}${BACKUP_SUFFIX}`
    let before = await readText(file)
    // A run cut short mid-write leaves the backup as the only whole copy.
    const saved = isUsable(before) ? null : await readText(backup)
    if (isUsable(saved)) {
      await writeCredentials(file, saved)
      before = saved
    }
    // Claude Code renews only within 5 minutes of expiry; asking earlier spends a message for nothing.
    if (!isUsable(before) || !claudeSecretNeedsRefresh(before, now())) {
      failures.delete(home)
      return 'not-due'
    }
    if (!deps.enabled()) {
      return 'disabled'
    }
    const failure = failures.get(home)
    // A new sign-in changes the file and is tried at once.
    if (failure && failure.credentials === before && now() < failure.retryAt) {
      return 'backoff'
    }
    if (await deps.isLoginInUse(home, systemDefault)) {
      return 'in-use'
    }
    await writeCredentials(backup, before)
    const output = await deps.runClaude(home, systemDefault).then(
      (result) => result.output,
      (error: unknown) => String(error)
    )
    let after = await readText(file)
    if (!isUsable(after)) {
      await writeCredentials(file, before)
      after = before
    }
    await rm(backup, { force: true })
    // The file decides: a spent account renews and still exits non-zero.
    if (!claudeSecretNeedsRefresh(after, now())) {
      failures.delete(home)
      return 'renewed'
    }
    const count = (failure?.credentials === after ? failure.count : 0) + 1
    failures.set(home, {
      reason: classifyFailure(output),
      count,
      retryAt: now() + Math.min(FIRST_RETRY_MS * 2 ** (count - 1), MAX_RETRY_MS),
      credentials: after
    })
    return 'failed'
  }

  return {
    renew(home: string, systemDefault = false): Promise<ClaudeRenewalOutcome> {
      let run = inFlight.get(home)
      if (!run) {
        run = attempt(home, systemDefault)
          .catch((): ClaudeRenewalOutcome => 'failed')
          .finally(() => inFlight.delete(home))
        inFlight.set(home, run)
      }
      return run
    },
    failureFor: (home: string): ClaudeRenewalFailure | undefined => failures.get(home)?.reason
  }
}

export type ClaudeLoginRenewal = ReturnType<typeof createClaudeLoginRenewal>

let installed: ClaudeLoginRenewal | null = null

/** Installed only on the host that owns the refresh tokens. */
export function installClaudeLoginRenewal(renewal: ClaudeLoginRenewal | null): void {
  installed = renewal
}

export function getClaudeLoginRenewal(): ClaudeLoginRenewal | null {
  return installed
}
