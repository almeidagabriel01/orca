import { homedir } from 'node:os'
import { CLAUDE_SYSTEM_DEFAULT_SYNC_ID } from '#shared/account-sync/account-sync-secrets'
import type { GlobalSettings } from '#shared/settings/global-settings-types'
import {
  readUserClaudeConfigDir,
  resolveClaudeDefaultHome
} from '../claude-accounts/profiles/claude-profile-paths'
import { getClaudeProfileRouter } from '../claude-accounts/profiles/routing/claude-profile-installed-router'
import { readActiveClaudeKeychainCredentialsStrict } from '../claude-accounts/runtime-auth/keychain'
import { waitForClaudeKeychainRead } from '../claude-accounts/runtime-auth/keychain-approval-reads'
import { writeActiveClaudeKeychainCredentials } from '../claude-accounts/runtime-auth/keychain-mutations'
import { getClaudeLoginRenewal } from '../claude-accounts/idle-renewal/claude-login-renewal'
import { createAccountSecretSync } from './account-sync-secrets'

/** Secret sync bound to this host's settings and Claude profile router. */
export function createHostAccountSecretSync(
  getSettings: () => Partial<Pick<GlobalSettings, 'claudeManagedAccounts' | 'codexManagedAccounts'>>
): ReturnType<typeof createAccountSecretSync> {
  const codexAccounts = () => getSettings().codexManagedAccounts ?? []
  const systemClaudeHome = () =>
    resolveClaudeDefaultHome(homedir(), readUserClaudeConfigDir(process.env))
  return createAccountSecretSync({
    // WSL accounts hold host-local paths and never sync. System default Claude (e.g. Pallas) syncs too.
    listAccounts: () => {
      const s = getSettings()
      return [
        { provider: 'claude' as const, id: CLAUDE_SYSTEM_DEFAULT_SYNC_ID },
        ...(s.claudeManagedAccounts ?? [])
          .filter((a) => a.managedAuthRuntime !== 'wsl')
          .map((a) => ({ provider: 'claude' as const, id: a.id })),
        ...codexAccounts()
          .filter((a) => a.managedHomeRuntime !== 'wsl')
          .map((a) => ({ provider: 'codex' as const, id: a.id }))
      ]
    },
    claudeHome: (id) => {
      if (id === CLAUDE_SYSTEM_DEFAULT_SYNC_ID) {
        return systemClaudeHome()
      }
      const router = getClaudeProfileRouter()
      if (!router) {
        throw new Error('Claude profile router is not installed.')
      }
      return router.accountHome(id)
    },
    codexHome: (id) => codexAccounts().find((a) => a.id === id)?.managedHomePath ?? null,
    readClaudeKeychain:
      process.platform === 'darwin'
        ? (configDir) =>
            waitForClaudeKeychainRead((signal) =>
              readActiveClaudeKeychainCredentialsStrict(configDir, signal)
            )
        : null,
    writeClaudeKeychain:
      process.platform === 'darwin'
        ? (configDir, contents) => writeActiveClaudeKeychainCredentials(configDir, contents)
        : null,
    // Installed only on the owner; it holds the lock, the live-session check and the backoff.
    refreshClaudeAccount: async (home) => {
      await getClaudeLoginRenewal()?.renew(home, home === systemClaudeHome())
    }
  })
}
