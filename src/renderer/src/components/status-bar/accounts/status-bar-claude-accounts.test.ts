import { describe, expect, it } from 'vitest'
import type {
  ClaudeManagedAccountSummary,
  ClaudeRateLimitAccountsState
} from '../../../../../shared/agent-accounts/managed-account-types'
import {
  buildClaudeStatusSwitchGroups,
  signedInClaudeAccountCount
} from './status-bar-claude-accounts'

const ORG = 'org-eng'
const HOST = { runtime: 'host', wslDistro: null } as const

function account(
  id: string,
  email: string,
  extra: Partial<ClaudeManagedAccountSummary> = {}
): ClaudeManagedAccountSummary {
  return {
    id,
    email,
    organizationUuid: `${ORG}-${email}`,
    managedAuthRuntime: 'host',
    wslDistro: null,
    authMethod: 'subscription-oauth',
    createdAt: 1,
    updatedAt: 1,
    lastAuthenticatedAt: 1,
    ...extra
  }
}

function hostRows(state: ClaudeRateLimitAccountsState) {
  return buildClaudeStatusSwitchGroups(state, HOST)[0].targets.filter((t) => t.id !== null)
}

describe('Claude status switcher own login', () => {
  it('names the own login by nickname, else as this computer, never System default', () => {
    const own = (state: Partial<ClaudeRateLimitAccountsState>) =>
      buildClaudeStatusSwitchGroups({ accounts: [], activeAccountId: null, ...state }, HOST)[0]
        .targets[0]
    expect(
      own({ systemDefaultEmail: 'p@example.com', systemDefaultDisplayName: 'Pallas' })
    ).toMatchObject({
      id: null,
      label: 'Pallas',
      active: true
    })
    expect(own({}).label).toBe("This computer's login")
  })
})

describe('Claude rows for the same login minted by two hosts', () => {
  // The VPS record knows its organization; the copy the Mac synced does not.
  const pair = (activeId: string | null): ClaudeRateLimitAccountsState => ({
    accounts: [
      account('83bc', 'me@example.com', { updatedAt: 10 }),
      account('8ac2', 'Me@example.com', { organizationUuid: null, updatedAt: 20 }),
      account('solo', 'solo@example.com', { organizationUuid: null, updatedAt: 5 })
    ],
    activeAccountId: activeId,
    activeAccountIdsByRuntime: { host: activeId, wsl: {} }
  })

  it('shows one row and keeps the active id as that row', () => {
    for (const active of ['83bc', '8ac2']) {
      const rows = hostRows(pair(active))
      expect(rows.filter((r) => r.label.toLowerCase() === 'me')).toHaveLength(1)
      expect(rows.find((r) => r.active)?.id).toBe(active)
    }
  })
  it('counts the login once', () => {
    expect(signedInClaudeAccountCount(pair('83bc'))).toBe(2)
  })
})
