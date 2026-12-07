import { homedir } from 'node:os'
import { runProcess } from '@orca/process-host'
import { CLAUDE_SYSTEM_DEFAULT_SYNC_ID } from '../../shared/agent-accounts/account-sync-secrets'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import {
  readUserClaudeConfigDir,
  resolveClaudeDefaultHome
} from '../claude-accounts/profiles/claude-profile-paths'
import { getClaudeProfileRouter } from '../claude-accounts/profiles/routing/claude-profile-installed-router'
import {
  readActiveClaudeKeychainCredentialsStrict,
  writeActiveClaudeKeychainCredentials
} from '../claude-accounts/runtime-auth/keychain'
import { createAccountSecretSync } from './account-sync-secrets'

const CLAUDE_REFRESH_TIMEOUT_MS = 30_000
const CLAUDE_REFRESH_COOLDOWN_MS = 5 * 60_000

const inFlightClaudeRefresh = new Map<string, Promise<void>>()
const failedClaudeRefreshAt = new Map<string, number>()

async function refreshClaudeHomeOnOwner(home: string): Promise<void> {
  const lastFail = failedClaudeRefreshAt.get(home)
  if (lastFail !== undefined && Date.now() - lastFail < CLAUDE_REFRESH_COOLDOWN_MS) {
    return
  }
  const existing = inFlightClaudeRefresh.get(home)
  if (existing) {
    await existing
    return
  }
  const run = runProcess({
    program: 'claude',
    args: ['-p', 'ok', '--model', 'haiku', '--max-turns', '1', '--no-session-persistence'],
    env: { ...process.env, CLAUDE_CONFIG_DIR: home },
    input: '',
    timeoutMs: CLAUDE_REFRESH_TIMEOUT_MS,
    maxOutputBytes: 16 * 1024
  })
    .then((result) => {
      if (result.code === 0 && !result.timedOut && !result.signal) {
        failedClaudeRefreshAt.delete(home)
      } else {
        failedClaudeRefreshAt.set(home, Date.now())
      }
    })
    .catch(() => {
      failedClaudeRefreshAt.set(home, Date.now())
    })
    .finally(() => {
      inFlightClaudeRefresh.delete(home)
    })
  inFlightClaudeRefresh.set(home, run)
  await run
}

/** Secret sync bound to this host's settings and Claude profile router. */
export function createHostAccountSecretSync(
  getSettings: () => Partial<Pick<GlobalSettings, 'claudeManagedAccounts' | 'codexManagedAccounts'>>
): ReturnType<typeof createAccountSecretSync> {
  const codexAccounts = () => getSettings().codexManagedAccounts ?? []
  const systemClaudeHome = () =>
    resolveClaudeDefaultHome(homedir(), readUserClaudeConfigDir(process.env))
  return createAccountSecretSync({
    // WSL accounts hold host-local paths and never sync. System default Claude (e.g. ProOps) syncs too.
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
        ? (configDir) => readActiveClaudeKeychainCredentialsStrict(configDir)
        : null,
    writeClaudeKeychain:
      process.platform === 'darwin'
        ? (configDir, contents) => writeActiveClaudeKeychainCredentials(contents, configDir)
        : null,
    refreshClaudeAccount: process.platform === 'darwin' ? null : refreshClaudeHomeOnOwner
  })
}
