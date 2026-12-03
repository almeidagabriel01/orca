import { chmodSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { writeFileAtomically } from '../filesystem/atomic-file-publication'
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

function readFile(path: string): { contents: string; mtimeMs: number } | null {
  try {
    return {
      contents: readFileSync(path, 'utf-8'),
      mtimeMs: statSync(path).mtimeMs
    }
  } catch {
    return null
  }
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
    return readFile(fileFor(provider, home))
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
        const existing = readFile(target)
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
        mkdirSync(dirname(target), { recursive: true, mode: 0o700 })
        writeFileAtomically(target, secret.contents, { mode: 0o600 })
        chmodSync(target, 0o600)
        done('written')
      }
      return outcomes
    }
  }
}
