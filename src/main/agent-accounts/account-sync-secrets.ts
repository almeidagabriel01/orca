import { chmod, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { SyncedAccountProvider } from '../../shared/agent-accounts/account-sync-manifest'
import {
  CLAUDE_SYSTEM_DEFAULT_SYNC_ID,
  claudeSecretIdentity,
  claudeSecretNeedsRefresh,
  hasClaudeRefreshToken,
  isValidSecretContents,
  secretFreshness,
  stripClaudeRefreshToken,
  type AccountSecret,
  type AccountSecretOutcome,
  type AccountSecretsPayload
} from '../../shared/agent-accounts/account-sync-secrets'

export type AccountSecretSyncDeps = {
  /** Managed accounts (plus optional Claude system default); homes come from settings, never the payload. */
  listAccounts(): { provider: SyncedAccountProvider; id: string }[]
  claudeHome(accountId: string): string
  codexHome(accountId: string): string | null
  /** macOS only: Keychain item for a Claude config dir (undefined = system default). Null on Linux. */
  readClaudeKeychain: ((configDir: string | undefined) => Promise<string | null>) | null
  /** macOS only: writes a Claude Keychain item via stdin (never argv). */
  writeClaudeKeychain?: ((configDir: string | undefined, contents: string) => Promise<void>) | null
  /** Owner-only hook to refresh an expiring Claude OAuth token on disk before serving followers. */
  refreshClaudeAccount?: ((home: string) => Promise<void>) | null
  now?: () => number
}

const REFRESH_FAILURE_COOLDOWN_MS = 5 * 60_000

const fileFor = (provider: SyncedAccountProvider, home: string): string =>
  join(home, provider === 'claude' ? '.credentials.json' : 'auth.json')

const keychainDirFor = (accountId: string, home: string): string | undefined =>
  accountId === CLAUDE_SYSTEM_DEFAULT_SYNC_ID ? undefined : home

async function readCredentialFile(
  path: string
): Promise<{ contents: string; mtimeMs: number } | null> {
  try {
    return { contents: await readFile(path, 'utf-8'), mtimeMs: (await stat(path)).mtimeMs }
  } catch {
    return null
  }
}

/** Tmp file is created 0600 so the token is never world-readable, then renamed over the target. */
async function writeSecretFile(target: string, contents: string): Promise<void> {
  await mkdir(dirname(target), { recursive: true, mode: 0o700 })
  const tmp = `${target}.${process.pid}.tmp`
  await writeFile(tmp, contents, { mode: 0o600 })
  await chmod(tmp, 0o600)
  await rename(tmp, target)
}

/** Reads and writes account credentials. Contents never reach a log or an error. */
export function createAccountSecretSync(deps: AccountSecretSyncDeps): {
  collect(options?: { refreshExpiring?: boolean }): Promise<AccountSecretsPayload>
  apply(payload: AccountSecretsPayload): Promise<AccountSecretOutcome[]>
} {
  const now = deps.now ?? Date.now
  const inFlightRefresh = new Map<string, Promise<void>>()
  const failedRefreshAt = new Map<string, number>()

  const homeOf = (provider: SyncedAccountProvider, id: string): string | null =>
    provider === 'claude' ? deps.claudeHome(id) : deps.codexHome(id)

  async function read(
    provider: SyncedAccountProvider,
    accountId: string,
    home: string
  ): Promise<{ contents: string; mtimeMs: number } | null> {
    if (provider === 'claude' && deps.readClaudeKeychain) {
      const fromKeychain = await deps
        .readClaudeKeychain(keychainDirFor(accountId, home))
        .catch(() => null)
      if (fromKeychain) {
        return { contents: fromKeychain, mtimeMs: 0 }
      }
    }
    return readCredentialFile(fileFor(provider, home))
  }

  async function refreshOnce(home: string): Promise<void> {
    if (!deps.refreshClaudeAccount) {
      return
    }
    const lastFail = failedRefreshAt.get(home)
    if (lastFail !== undefined && now() - lastFail < REFRESH_FAILURE_COOLDOWN_MS) {
      return
    }
    const existing = inFlightRefresh.get(home)
    if (existing) {
      await existing
      return
    }
    const run = deps
      .refreshClaudeAccount(home)
      .then(() => {
        failedRefreshAt.delete(home)
      })
      .catch(() => {
        failedRefreshAt.set(home, now())
      })
      .finally(() => {
        inFlightRefresh.delete(home)
      })
    inFlightRefresh.set(home, run)
    await run
  }

  return {
    async collect(options) {
      const secrets: AccountSecret[] = []
      for (const { provider, id } of deps.listAccounts()) {
        const home = homeOf(provider, id)
        if (!home) {
          continue
        }
        let found = await read(provider, id, home)
        if (
          options?.refreshExpiring &&
          provider === 'claude' &&
          deps.refreshClaudeAccount &&
          found &&
          isValidSecretContents(found.contents) &&
          claudeSecretNeedsRefresh(found.contents, now())
        ) {
          await refreshOnce(home)
          found = (await read(provider, id, home)) ?? found
        }
        if (found && isValidSecretContents(found.contents)) {
          secrets.push({
            provider,
            accountId: id,
            contents: found.contents,
            updatedAt: secretFreshness(provider, found.contents, found.mtimeMs)
          })
        }
      }
      return { version: 1, secrets }
    },

    async apply(payload) {
      const known = new Set(deps.listAccounts().map((a) => `${a.provider}:${a.id}`))
      const isFollower = payload.role === 'follower'
      const outcomes: AccountSecretOutcome[] = []
      for (const secret of payload.secrets) {
        const { provider, accountId } = secret
        const done = (status: AccountSecretOutcome['status']): void => {
          outcomes.push({ provider, accountId, status })
        }
        if (!known.has(`${provider}:${accountId}`)) {
          done('no-account')
          continue
        }
        if (!isValidSecretContents(secret.contents)) {
          done('invalid')
          continue
        }
        const home = homeOf(provider, accountId)
        if (!home) {
          done('no-account')
          continue
        }
        const contentsToWrite =
          isFollower && provider === 'claude'
            ? stripClaudeRefreshToken(secret.contents)
            : secret.contents
        const existing = await read(provider, accountId, home)
        if (provider === 'claude' && accountId === CLAUDE_SYSTEM_DEFAULT_SYNC_ID && existing) {
          const existingId = claudeSecretIdentity(existing.contents)
          const incomingId = claudeSecretIdentity(contentsToWrite)
          if (existingId && incomingId && existingId !== incomingId) {
            done('identity-mismatch')
            continue
          }
        }
        if (existing?.contents === contentsToWrite) {
          done('unchanged')
          continue
        }
        const existingFreshness = existing
          ? secretFreshness(provider, existing.contents, existing.mtimeMs)
          : -1
        // A follower sheds its refreshToken once the owner holds the same or newer token.
        const shedsFollowerRefresh =
          isFollower &&
          provider === 'claude' &&
          existing !== null &&
          existingFreshness === secret.updatedAt &&
          hasClaudeRefreshToken(existing.contents) &&
          !hasClaudeRefreshToken(contentsToWrite)
        if (existing && existingFreshness >= secret.updatedAt && !shedsFollowerRefresh) {
          done('older')
          continue
        }
        if (provider === 'claude' && deps.readClaudeKeychain) {
          if (!deps.writeClaudeKeychain) {
            done('unsupported')
            continue
          }
          try {
            await deps.writeClaudeKeychain(keychainDirFor(accountId, home), contentsToWrite)
          } catch {
            done('unsupported')
            continue
          }
          done('written')
          continue
        }
        await writeSecretFile(fileFor(provider, home), contentsToWrite)
        done('written')
      }
      return outcomes
    }
  }
}
