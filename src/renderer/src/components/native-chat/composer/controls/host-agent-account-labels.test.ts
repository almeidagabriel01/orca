import { describe, expect, it } from 'vitest'
import { antigravitySwitchAccounts } from './host-agent-account-labels'
import type { AntigravityAccountState } from '../../../../../../shared/agent-accounts/antigravity/antigravity-account-types'

const state = (over: Partial<AntigravityAccountState>): AntigravityAccountState => ({
  accounts: [],
  activeAccountId: null,
  currentAccount: null,
  selectedAccountId: null,
  ...over
})
const saved = {
  id: 'job',
  email: 'job@x.com',
  subject: null,
  authMethod: 'google',
  createdAt: 0,
  updatedAt: 0
}
const current = (email: string) => ({
  email,
  subject: null,
  authMethod: 'google',
  identityKnown: true
})

describe('antigravitySwitchAccounts', () => {
  it('lists accounts even while chats run on Orca sign-in', () => {
    const rows = antigravitySwitchAccounts(state({ chatUsesAgy: false, accounts: [saved] }), null)
    expect(rows?.map((r) => r.id)).toEqual(['job'])
  })

  it('adds agy main login when it is not a saved account, selected if no saved one is', () => {
    const rows = antigravitySwitchAccounts(
      state({ accounts: [saved], currentAccount: current('me@x.com') }),
      null
    )
    expect(rows?.map((r) => [r.label, r.selected, r.main])).toEqual([
      ['me', true, true],
      ['job', false, undefined]
    ])
  })

  it('does not duplicate a login that is saved', () => {
    const rows = antigravitySwitchAccounts(
      state({
        accounts: [saved],
        selectedAccountId: 'job',
        currentAccount: current('job@x.com')
      }),
      null
    )
    expect(rows).toHaveLength(1)
  })
})
