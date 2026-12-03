import { managedAccountIdentity } from '../../shared/agent-accounts/account-name-identity'
import {
  accountIdentityKey,
  resolveAccountName,
  type AccountNames
} from '../../shared/agent-accounts/account-names'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import type { AccountSecretOutcome } from '../../shared/agent-accounts/account-sync-secrets'
import type { AccountSyncPort } from './account-sync-reconcile'

type SyncAccountRecord = {
  id: string
  email: string
  updatedAt: number
  organizationUuid?: string | null
  workspaceAccountId?: string | null
  managedAuthRuntime?: 'host' | 'wsl'
  managedHomeRuntime?: 'host' | 'wsl'
  awaitingCredential?: true
}

type SyncStore = {
  getSettings: () => Pick<GlobalSettings, 'accountNames'> &
    Partial<Pick<GlobalSettings, 'claudeManagedAccounts' | 'codexManagedAccounts'>> &
    Partial<Pick<GlobalSettings, 'activeClaudeManagedAccountId' | 'activeCodexManagedAccountId'>>
  updateSettings: (
    patch: Partial<GlobalSettings>,
    options?: { notifyListeners?: boolean }
  ) => unknown
}

/** The settings-backed half of a provider's sync port; the service supplies the mutating actions. */
export function storeSyncPort(
  provider: 'claude' | 'codex',
  store: SyncStore,
  actions: Pick<AccountSyncPort, 'createAwaitingCredential' | 'remove' | 'rename' | 'select'>
): AccountSyncPort {
  const listKey = provider === 'claude' ? 'claudeManagedAccounts' : 'codexManagedAccounts'
  const activeKey =
    provider === 'claude' ? 'activeClaudeManagedAccountId' : 'activeCodexManagedAccountId'
  const records = (): SyncAccountRecord[] => store.getSettings()[listKey] ?? []
  const names = (): AccountNames | undefined => store.getSettings().accountNames
  return {
    provider,
    ...actions,
    // WSL accounts hold host-local paths and never sync.
    listAccounts: () =>
      records()
        .filter((a) => (a.managedAuthRuntime ?? a.managedHomeRuntime) !== 'wsl')
        .map((a) => {
          const identity = managedAccountIdentity(a)
          const key = accountIdentityKey(provider, identity)
          return {
            id: a.id,
            email: a.email || null,
            displayName: resolveAccountName(names(), provider, identity) ?? null,
            updatedAt: Math.max(a.updatedAt, (key && names()?.[key]?.updatedAt) || 0),
            organization: identity.organization ?? null,
            ...(a.awaitingCredential ? { awaitingCredential: true } : {})
          }
        }),
    getActiveId: () => store.getSettings()[activeKey] ?? null,
    reorder: (ids) => {
      const rank = (id: string): number => (ids.includes(id) ? ids.indexOf(id) : ids.length)
      const sorted = [...records()].sort((a, b) => rank(a.id) - rank(b.id))
      store.updateSettings({ [listKey]: sorted }, { notifyListeners: true })
    }
  }
}

type SyncAccountService = {
  registration: {
    createAwaitingCredential: AccountSyncPort['createAwaitingCredential']
  }
  serializeMutation: <T>(operation: () => Promise<T>) => Promise<T>
  removeAccount: (id: string) => Promise<unknown>
  renameAccount: (id: string, name: string | null) => unknown
  selectAccount: (id: string | null) => Promise<unknown>
}

/** Sync ports for Claude and Codex, backed by `store` and driven through the account services. */
export function accountSyncPorts(
  store: SyncStore,
  services: {
    claudeAccounts: SyncAccountService
    codexAccounts: SyncAccountService
  }
): AccountSyncPort[] {
  const actions = (s: SyncAccountService) => ({
    createAwaitingCredential: (a: Parameters<AccountSyncPort['createAwaitingCredential']>[0]) =>
      s.serializeMutation(() => s.registration.createAwaitingCredential(a)),
    remove: async (id: string) => void (await s.removeAccount(id)),
    rename: async (id: string, name: string | null) => void (await s.renameAccount(id, name)),
    select: async (id: string | null) => void (await s.selectAccount(id))
  })
  return [
    storeSyncPort('claude', store, actions(services.claudeAccounts)),
    storeSyncPort('codex', store, actions(services.codexAccounts))
  ]
}

/** A credential written by sync ends the account's wait; its next sign-in no longer has to clear it. */
export function clearAwaitingCredential(
  store: Pick<SyncStore, 'getSettings' | 'updateSettings'>,
  outcomes: AccountSecretOutcome[]
): void {
  const written = new Set(
    outcomes.filter((o) => o.status === 'written').map((o) => `${o.provider}:${o.accountId}`)
  )
  if (written.size === 0) {
    return
  }
  const settings = store.getSettings()
  const clear = <T extends { id: string; awaitingCredential?: true }>(
    provider: 'claude' | 'codex',
    accounts: T[] | undefined
  ): T[] | undefined =>
    accounts?.map((a) =>
      a.awaitingCredential && written.has(`${provider}:${a.id}`)
        ? { ...a, awaitingCredential: undefined }
        : a
    )
  store.updateSettings(
    {
      claudeManagedAccounts: clear('claude', settings.claudeManagedAccounts),
      codexManagedAccounts: clear('codex', settings.codexManagedAccounts)
    },
    { notifyListeners: true }
  )
}
