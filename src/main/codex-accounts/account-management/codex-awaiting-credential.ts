import type { Store } from '../../persistence/loading-store/store'
import type { CodexAccountSelection } from './codex-account-selection'
import type { CodexManagedHomeLifecycle } from '../managed-homes/codex-managed-home-lifecycle'

export type AwaitingCodexAccount = { id: string; email: string | null; updatedAt: number }

/** Saves an account that another host synced: an empty managed home, no login yet. */
export async function createAwaitingCodexCredential(
  dependencies: {
    store: Store
    selection: CodexAccountSelection
    managedHomes: CodexManagedHomeLifecycle
  },
  account: AwaitingCodexAccount
): Promise<void> {
  if (dependencies.selection.findAccount(account.id)) {
    return
  }
  const home = await dependencies.managedHomes.create(account.id, { runtime: 'host' })
  const now = Date.now()
  dependencies.selection.saveSettings({
    codexManagedAccounts: [
      ...dependencies.store.getSettings().codexManagedAccounts,
      {
        id: account.id,
        email: account.email ?? '',
        ...home,
        createdAt: now,
        updatedAt: account.updatedAt,
        lastAuthenticatedAt: 0,
        awaitingCredential: true
      }
    ]
  })
}
