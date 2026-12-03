import { describe, expect, it } from 'vitest'
import { buildCodexStatusSwitchGroups } from './status-bar-codex-accounts'

const stamp = { createdAt: 0, updatedAt: 0, lastAuthenticatedAt: 0 }

describe('Codex status switcher rows', () => {
  it('shows nicknames without emails or System default', () => {
    const [host] = buildCodexStatusSwitchGroups(
      {
        accounts: [
          {
            id: 'ops',
            email: 'ops@example.com',
            displayName: 'Ops',
            managedHomeRuntime: 'host',
            ...stamp
          }
        ],
        activeAccountId: null,
        systemDefaultDisplayName: 'Pessoal'
      },
      { runtime: 'host', wslDistro: null }
    )
    expect(host.targets.map(({ name, detail, active }) => ({ name, detail, active }))).toEqual([
      { name: 'Pessoal', detail: null, active: true },
      { name: 'Ops', detail: null, active: false }
    ])
    const [unnamed] = buildCodexStatusSwitchGroups(
      { accounts: [], activeAccountId: null },
      { runtime: 'host', wslDistro: null }
    )
    expect(unnamed.targets[0]?.name).toBe("This computer's login")
  })

  const saved = (id: string, email: string, extra = {}) => ({
    id,
    email,
    managedHomeRuntime: 'host' as const,
    ...stamp,
    ...extra
  })
  const rows = (
    accounts: ReturnType<typeof saved>[],
    activeAccountId: string | null,
    systemEmail?: string
  ) =>
    buildCodexStatusSwitchGroups(
      {
        accounts,
        activeAccountId,
        ...(systemEmail
          ? {
              systemDefault: {
                hasAuth: true,
                authKind: 'oauth' as const,
                email: systemEmail,
                providerAccountId: null,
                workspaceLabel: null
              }
            }
          : {})
      },
      { runtime: 'host', wslDistro: null }
    )[0].targets.map(({ id, active }) => ({ id, active }))

  it('shows one row for one login saved under two ids, keeping the active one', () => {
    const pair = [saved('a1', 'me@example.com'), saved('a2', 'ME@example.com')]
    expect(rows(pair, 'a2')).toEqual([
      { id: null, active: false },
      { id: 'a2', active: true }
    ])
    // none active: the one holding its credential stands for the login
    expect(
      rows([saved('a1', 'me@example.com', { awaitingCredential: true }), pair[1]], null)
    ).toEqual([
      { id: null, active: true },
      { id: 'a2', active: false }
    ])
  })
  it('does not list the System default login twice', () => {
    const own = [saved('c5', 'me@example.com')]
    expect(rows(own, null, 'me@example.com')).toEqual([{ id: null, active: true }])
    expect(rows(own, 'c5', 'me@example.com')).toEqual([{ id: 'c5', active: true }])
  })
  it('keeps accounts of other logins, and one without email on its own', () => {
    expect(
      rows(
        [saved('x', 'one@example.com'), saved('y', ''), saved('z', '')],
        null,
        'me@example.com'
      ).map((r) => r.id)
    ).toEqual([null, 'x', 'y', 'z'])
  })
})
