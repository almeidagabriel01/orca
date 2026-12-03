import { describe, expect, it } from 'vitest'
import type {
  ClaudeManagedAccount,
  CodexManagedAccount
} from '../../shared/agent-accounts/managed-account-types'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import { clearAwaitingCredential } from './account-sync-store-port'

const claude = (id: string): ClaudeManagedAccount => ({
  id,
  email: `${id}@example.com`,
  managedAuthPath: `/tmp/${id}`,
  authMethod: 'unknown',
  createdAt: 1,
  updatedAt: 1,
  lastAuthenticatedAt: 0,
  awaitingCredential: true
})
const codex = (id: string): CodexManagedAccount => ({
  id,
  email: `${id}@example.com`,
  managedHomePath: `/tmp/${id}`,
  createdAt: 1,
  updatedAt: 1,
  lastAuthenticatedAt: 0,
  awaitingCredential: true
})

describe('clearAwaitingCredential', () => {
  it('clears only accounts whose credential was written', () => {
    const patches: Partial<GlobalSettings>[] = []
    clearAwaitingCredential(
      {
        getSettings: () => ({
          accountNames: undefined,
          claudeManagedAccounts: [claude('a'), claude('b')],
          codexManagedAccounts: [codex('a')]
        }),
        updateSettings: (patch) => void patches.push(patch)
      },
      [
        { provider: 'claude', accountId: 'a', status: 'written' },
        { provider: 'claude', accountId: 'b', status: 'older' },
        { provider: 'codex', accountId: 'a', status: 'unchanged' }
      ]
    )
    expect(patches).toHaveLength(1)
    expect(patches[0].claudeManagedAccounts?.map((a) => a.awaitingCredential)).toEqual([
      undefined,
      true
    ])
    expect(patches[0].codexManagedAccounts?.[0]?.awaitingCredential).toBe(true)
  })

  it('does not touch settings when nothing was written', () => {
    let calls = 0
    clearAwaitingCredential(
      {
        getSettings: () => ({ accountNames: undefined }),
        updateSettings: () => void calls++
      },
      [{ provider: 'claude', accountId: 'a', status: 'older' }]
    )
    expect(calls).toBe(0)
  })
})
