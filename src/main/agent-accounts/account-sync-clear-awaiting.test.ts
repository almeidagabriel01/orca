import { describe, expect, it } from 'vitest'
import { clearAwaitingCredential } from './account-sync-store-port'

const record = (id: string, awaiting: boolean) => ({
  id,
  email: `${id}@example.com`,
  updatedAt: 1,
  ...(awaiting ? { awaitingCredential: true as const } : {})
})

describe('clearAwaitingCredential', () => {
  it('clears only accounts whose credential was written', () => {
    const patches: Record<string, { id: string; awaitingCredential?: true }[]>[] = []
    clearAwaitingCredential(
      {
        getSettings: () => ({
          accountNames: undefined,
          claudeManagedAccounts: [record('a', true), record('b', true)],
          codexManagedAccounts: [record('a', true)]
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
    expect(patches[0].claudeManagedAccounts.map((a) => a.awaitingCredential)).toEqual([
      undefined,
      true
    ])
    expect(patches[0].codexManagedAccounts[0].awaitingCredential).toBe(true)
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
