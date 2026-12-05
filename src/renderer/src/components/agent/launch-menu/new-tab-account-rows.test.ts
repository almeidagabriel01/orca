import { describe, expect, it } from 'vitest'
import {
  accountOwnerForDetectionTarget,
  newTabAccountRows,
  nineRouterTerminalAgent
} from './new-tab-account-rows'

const owner = { kind: 'local' } as const
const claudeState = (emails: string[]) => {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: fixture carries only the fields the row builder reads
  return {
    accounts: emails.map((email, i) => ({ id: `c${i}`, email })),
    activeAccountId: 'c0',
    systemDefaultEmail: null
  } as never
}
const agyState = (emails: string[], current: string | null) => {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: fixture carries only the fields the row builder reads
  return {
    accounts: emails.map((email, i) => ({ id: `a${i}`, email })),
    selectedAccountId: 'a0',
    chatUsesAgy: false,
    currentAccount: current ? { email: current, identityKnown: true, unread: false } : null
  } as never
}

describe('newTabAccountRows', () => {
  it('lists every Claude account and Antigravity with its main login', () => {
    const rows = newTabAccountRows({
      owner,
      claude: claudeState(['a@x.com', 'b@x.com']),
      antigravity: agyState(['s@x.com'], 'main@x.com'),
      names: null,
      ownLogin: 'Own'
    })
    expect(rows.filter((r) => r.agent === 'claude').map((r) => r.id)).toEqual([
      'system',
      'c0',
      'c1'
    ])
    const agy = rows.filter((r) => r.agent === 'antigravity')
    expect(agy.map((r) => r.agySelect)).toEqual([undefined, 'a0'])
    expect(agy[0]?.label).toBe('main')
  })

  it('leaves a single login to the agent row', () => {
    expect(
      newTabAccountRows({
        owner,
        claude: claudeState([]),
        antigravity: agyState(['s@x.com'], null),
        names: null,
        ownLogin: 'Own'
      })
    ).toEqual([])
  })

  it('maps detection targets to account hosts', () => {
    expect(accountOwnerForDetectionTarget({ kind: 'local' })).toEqual({ kind: 'local' })
    expect(accountOwnerForDetectionTarget({ kind: 'runtime', environmentId: 'vps' })).toEqual({
      kind: 'environment',
      environmentId: 'vps'
    })
    expect(accountOwnerForDetectionTarget({ kind: 'ssh', connectionId: 'c' })).toBeNull()
  })
})

describe('isNineRouterAccount', () => {
  it('marks only the 9router choice, which renders as its own agent row', async () => {
    const { isNineRouterAccount } = await import('./new-tab-account-rows')
    expect(isNineRouterAccount({ id: '9router' })).toBe(true)
    expect(isNineRouterAccount({ id: 'system' })).toBe(false)
    expect(isNineRouterAccount(undefined)).toBe(false)
  })
})

describe('nineRouterTerminalAgent', () => {
  const nine = (agent: 'claude' | 'codex') => ({ agent, id: '9router' })
  it('runs Codex through the router only as a terminal agent', () => {
    expect(nineRouterTerminalAgent(nine('codex'), 'chat')).toBe('nine-router-codex')
    expect(nineRouterTerminalAgent(nine('codex'), 'cli')).toBe('nine-router-codex')
  })
  it('keeps the Claude chat route and starts the router agent in a terminal', () => {
    expect(nineRouterTerminalAgent(nine('claude'), 'chat')).toBeNull()
    expect(nineRouterTerminalAgent(nine('claude'), 'cli')).toBe('nine-router')
    expect(nineRouterTerminalAgent(nine('claude'), 'terminal')).toBe('nine-router')
  })
  it('ignores ordinary accounts', () => {
    expect(nineRouterTerminalAgent({ agent: 'claude', id: 'c0' }, 'cli')).toBeNull()
    expect(nineRouterTerminalAgent(undefined, 'cli')).toBeNull()
  })
})
