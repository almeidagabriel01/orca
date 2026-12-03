import { chmod, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { SyncedAccountProvider } from '../../shared/agent-accounts/account-sync-manifest'
import {
  isValidSecretContents,
  secretFreshness,
  type AccountSecret,
  type AccountSecretOutcome,
  type AccountSecretsPayload
} from '../../shared/agent-accounts/account-sync-secrets'

export type AccountSecretSyncDeps = {
  /** Managed accounts of this host; homes come from settings, never from the payload. */
  listAccounts(): { provider: SyncedAccountProvider; id: string }[]
  claudeHome(accountId: string): string
  codexHome(accountId: string): string | null
  /** macOS only: Keychain item for a Claude config dir. Null on Linux. */
  readClaudeKeychain: ((configDir: string) => Promise<string | null>) | null
}

const fileFor = (provider: SyncedAccountProvider, home: string): string =>
  join(home, provider === 'claude' ? '.credentials.json' : 'auth.json')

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

/** Reads and writes the credentials of managed accounts. Contents never reach a log or an error. */
export function createAccountSecretSync(deps: AccountSecretSyncDeps): {
  collect(): Promise<AccountSecretsPayload>
  apply(payload: AccountSecretsPayload): Promise<AccountSecretOutcome[]>
} {
  const homeOf = (provider: SyncedAccountProvider, id: string): string | null =>
    provider === 'claude' ? deps.claudeHome(id) : deps.codexHome(id)

  async function read(
    provider: SyncedAccountProvider,
    home: string
  ): Promise<{ contents: string; mtimeMs: number } | null> {
    if (provider === 'claude' && deps.readClaudeKeychain) {
      const fromKeychain = await deps.readClaudeKeychain(home).catch(() => null)
      if (fromKeychain) {
        return { contents: fromKeychain, mtimeMs: 0 }
      }
    }
    return readCredentialFile(fileFor(provider, home))
  }

  return {
    async collect() {
      const secrets: AccountSecret[] = []
      for (const { provider, id } of deps.listAccounts()) {
        const home = homeOf(provider, id)
        const found = home ? await read(provider, home) : null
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
        // ponytail: macOS keeps Claude in the Keychain; writing it needs argv/ACL work, so Mac is send-only for Claude.
        if (provider === 'claude' && deps.readClaudeKeychain) {
          done('unsupported')
          continue
        }
        const home = homeOf(provider, accountId)
        if (!home) {
          done('no-account')
          continue
        }
        const target = fileFor(provider, home)
        const existing = await readCredentialFile(target)
        if (existing?.contents === secret.contents) {
          done('unchanged')
          continue
        }
        if (
          existing &&
          secretFreshness(provider, existing.contents, existing.mtimeMs) >= secret.updatedAt
        ) {
          done('older')
          continue
        }
        await writeSecretFile(target, secret.contents)
        done('written')
      }
      return outcomes
    }
  }
}
