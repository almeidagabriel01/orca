import { describe, expect, it } from 'vitest'
import { withAccountName } from '../account-names'
import type { AntigravityAccountState } from './antigravity-account-types'
import { antigravityChatAccountLabel } from './antigravity-account-label'

const names = withAccountName({}, 'antigravity:me@gmail.example', 'Home', 1)
const saved = (id: string, email: string) => ({
  id,
  email,
  subject: null,
  authMethod: 'oauth',
  createdAt: 1,
  updatedAt: 1
})
const state = (patch: Partial<AntigravityAccountState>): AntigravityAccountState => ({
  accounts: [saved('a', 'me@gmail.example'), saved('b', 'work@corp.example')],
  activeAccountId: null,
  selectedAccountId: null,
  currentAccount: null,
  ...patch
})

describe('antigravityChatAccountLabel', () => {
  it("shows the selected account's name, else its email's local part", () => {
    expect(antigravityChatAccountLabel(state({ selectedAccountId: 'a' }), names)).toBe('Home')
    expect(antigravityChatAccountLabel(state({ activeAccountId: 'b' }), names)).toBe('work')
  })

  it("names agy's current login when nothing saved is chosen", () => {
    const current = {
      email: 'ME@gmail.example',
      subject: 's',
      authMethod: 'oauth',
      identityKnown: true
    }
    expect(antigravityChatAccountLabel(state({ currentAccount: current }), names)).toBe('Home')
  })

  it("is null while agy's login is unread or signed out", () => {
    const unread = {
      email: null,
      subject: null,
      authMethod: 'oauth',
      identityKnown: false,
      unread: true as const
    }
    expect(antigravityChatAccountLabel(state({ currentAccount: unread }), names)).toBeNull()
    expect(antigravityChatAccountLabel(state({}), names)).toBeNull()
    expect(antigravityChatAccountLabel(null, names)).toBeNull()
  })
})
