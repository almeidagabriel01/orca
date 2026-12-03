import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import { getClaudeProfileRouter } from '../claude-accounts/profiles/routing/claude-profile-installed-router'
import { readActiveClaudeKeychainCredentialsStrict } from '../claude-accounts/runtime-auth/keychain'
import { createAccountSecretSync } from './account-sync-secrets'

/** Secret sync bound to this host's settings and Claude profile router. */
export function createHostAccountSecretSync(
  getSettings: () => Partial<Pick<GlobalSettings, 'claudeManagedAccounts' | 'codexManagedAccounts'>>
): ReturnType<typeof createAccountSecretSync> {
  const codexAccounts = () => getSettings().codexManagedAccounts ?? []
  return createAccountSecretSync({
    // WSL accounts hold host-local paths and never sync.
    listAccounts: () => {
      const s = getSettings()
      return [
        ...(s.claudeManagedAccounts ?? [])
          .filter((a) => a.managedAuthRuntime !== 'wsl')
          .map((a) => ({ provider: 'claude' as const, id: a.id })),
        ...codexAccounts()
          .filter((a) => a.managedHomeRuntime !== 'wsl')
          .map((a) => ({ provider: 'codex' as const, id: a.id }))
      ]
    },
    claudeHome: (id) => {
      const router = getClaudeProfileRouter()
      if (!router) {
        throw new Error('Claude profile router is not installed.')
      }
      return router.accountHome(id)
    },
    codexHome: (id) => codexAccounts().find((a) => a.id === id)?.managedHomePath ?? null,
    readClaudeKeychain:
      process.platform === 'darwin'
        ? (configDir) => readActiveClaudeKeychainCredentialsStrict(configDir)
        : null
  })
}
