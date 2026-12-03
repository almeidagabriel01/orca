import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import { getClaudeProfileRouter } from '../claude-accounts/profiles/routing/claude-profile-installed-router'
import { readActiveClaudeKeychainCredentialsStrict } from '../claude-accounts/runtime-auth/keychain'
import { createAccountSecretSync } from './account-sync-secrets'

/** Secret sync bound to this host's settings and Claude profile router. */
export function createHostAccountSecretSync(
  getSettings: () => GlobalSettings
): ReturnType<typeof createAccountSecretSync> {
  return createAccountSecretSync({
    listAccounts: () => {
      const s = getSettings()
      return [
        ...s.claudeManagedAccounts.map((a) => ({
          provider: 'claude' as const,
          id: a.id
        })),
        ...s.codexManagedAccounts.map((a) => ({
          provider: 'codex' as const,
          id: a.id
        }))
      ]
    },
    claudeHome: (id) => {
      const router = getClaudeProfileRouter()
      if (!router) {
        throw new Error('Claude profile router is not installed.')
      }
      return router.accountHome(id)
    },
    codexHome: (id) =>
      getSettings().codexManagedAccounts.find((a) => a.id === id)?.managedHomePath ?? null,
    readClaudeKeychain:
      process.platform === 'darwin'
        ? (configDir) => readActiveClaudeKeychainCredentialsStrict(configDir)
        : null
  })
}
