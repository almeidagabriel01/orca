// @vitest-environment happy-dom
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { claudeChatAccountRows, useHostProviderAccounts } from './host-claude-chat-accounts'

const fetchSnapshot = vi.hoisted(() => vi.fn())
vi.mock('@/runtime/provider-accounts/observations/runtime-provider-accounts-client', () => ({
  fetchProviderAccountsSnapshot: fetchSnapshot
}))

afterEach(() => {
  cleanup()
  fetchSnapshot.mockReset()
})

it('reloads the roster after opening, including an account without an organization', async () => {
  const stamp = { createdAt: 0, updatedAt: 0, lastAuthenticatedAt: 0 }
  const existing = {
    id: 'one',
    email: 'one@example.com',
    organizationUuid: 'org',
    authMethod: 'subscription-oauth' as const,
    ...stamp
  }
  const added = {
    id: 'two',
    email: 'two@example.com',
    organizationUuid: null,
    authMethod: 'subscription-oauth' as const,
    ...stamp
  }
  const snapshot = (accounts: (typeof existing | typeof added)[]) => ({
    claude: { accounts, activeAccountId: null },
    codex: { accounts: [], activeAccountId: null },
    rateLimits: null
  })
  fetchSnapshot
    .mockResolvedValueOnce(snapshot([existing]))
    .mockResolvedValueOnce(snapshot([existing, added]))
  const target = { kind: 'local' as const }
  const { result, rerender } = renderHook(
    ({ revision }) => useHostProviderAccounts(target, revision),
    { initialProps: { revision: 0 } }
  )
  await waitFor(() => expect(result.current?.claude.accounts).toHaveLength(1))
  rerender({ revision: 1 })
  await waitFor(() => expect(result.current?.claude.accounts).toHaveLength(2))
  expect(claudeChatAccountRows(result.current!.claude).map((row) => row.value)).toEqual([
    'one',
    'two'
  ])
})
