import { describe, expect, it } from 'vitest'
import type { AntigravitySwitchAccount } from './native-chat-agent-switch-account-rows'
import { translate } from '@/i18n/i18n'
import { createEmptyRateLimitState } from '../../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type { ProviderRateLimits } from '../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { accountMenuModel, switchRowUsage } from './native-chat-agent-switch-rows'
import { composerAccountView } from './native-chat-composer-account-view'

const reading = (
  provider: ProviderRateLimits['provider'],
  status: ProviderRateLimits['status']
): ProviderRateLimits => ({
  provider,
  session: null,
  weekly: null,
  updatedAt: 1,
  error: null,
  status
})

describe('accountMenuModel Claude accounts', () => {
  const stamp = { createdAt: 0, updatedAt: 0, lastAuthenticatedAt: 0 }
  const claude = (activeAccountId: string | null, systemDefaultEmail?: string) => ({
    accounts: [
      {
        id: 'borage',
        email: 'b@example.com',
        displayName: 'Borage',
        authMethod: 'subscription-oauth' as const,
        ...stamp
      }
    ],
    activeAccountId,
    ...(systemDefaultEmail ? { systemDefaultEmail, systemDefaultDisplayName: 'Pallas' } : {})
  })
  const model = (accounts: ReturnType<typeof claude>, choice?: string) =>
    accountMenuModel({
      agent: 'claude',
      choice,
      accounts: {
        claude: accounts,
        codex: { accounts: [], activeAccountId: null },
        rateLimits: null
      },
      usage: null,
      display: 'used',
      now: 0,
      locale: 'en',
      t: translate
    })
  const summary = (m: ReturnType<typeof model>) =>
    m.rows.map((row) => [row.label, row.value === m.value, Boolean(row.isDefault)])

  it('follows the host as the own login row, selected and badged', () => {
    const m = model(claude(null, 'p@example.com'))
    expect(summary(m)).toEqual([
      ['Pallas', true, true],
      ['Borage', false, false],
      ['9router', false, false]
    ])
    expect(m.currentLabel).toBe('Pallas')
    expect(m.rows[0]?.target).toEqual({
      agent: 'claude',
      accountChoice: 'system'
    })
  })

  it("follows the host's saved selection; a pinned chat keeps the badge on the default", () => {
    expect(summary(model(claude('borage', 'p@example.com')))).toEqual([
      ['Pallas', false, false],
      ['Borage', true, true],
      ['9router', false, false]
    ])
    const pinned = model(claude(null, 'p@example.com'), 'borage')
    expect(summary(pinned)).toEqual([
      ['Pallas', false, true],
      ['Borage', true, false],
      ['9router', false, false]
    ])
    expect(pinned.currentLabel).toBe('Borage')
  })

  it('names an own login with no email as this computer and never says System default', () => {
    const m = model(claude(null))
    expect(m.rows[0]).toMatchObject({
      label: "This computer's login",
      isDefault: true
    })
    expect(m.rows.map((row) => row.label).join()).not.toMatch(/System default|Follow the host/)
  })
})

describe('accountMenuModel host account names', () => {
  const model = (agent: string, accountLabels?: Partial<Record<string, string>>) =>
    accountMenuModel({
      agent,
      choice: undefined,
      accounts: null,
      usage: null,
      display: 'used',
      now: 0,
      locale: 'en',
      t: translate,
      ...(accountLabels ? { accountLabels } : {})
    })

  it("names an agent's row and the pill by the host account's name", () => {
    const named = model('antigravity', { antigravity: 'Home' })
    const row = named.rows.find((r) => r.agent === 'antigravity')
    expect(row?.label).toBe('Home')
    expect(row?.destination).toBe('Antigravity · Home')
    expect(named.currentLabel).toBe('Home')
  })

  it('names nothing while the name is unknown', () => {
    expect(model('antigravity').currentLabel).toBeNull()
  })
})

describe('accountMenuModel Codex and Antigravity accounts', () => {
  const stamp = { createdAt: 0, updatedAt: 0, lastAuthenticatedAt: 0 }
  const codex = {
    accounts: [
      { id: 'work', email: 'w@example.com', displayName: 'Work', ...stamp },
      { id: 'side', email: 'side@example.com', ...stamp }
    ],
    activeAccountId: 'work',
    systemDefault: {
      hasAuth: true,
      authKind: 'oauth' as const,
      email: 'me@example.com',
      providerAccountId: null,
      workspaceLabel: null
    }
  }
  const spent = (resetsAt: number): ProviderRateLimits => ({
    ...reading('codex', 'ok'),
    session: {
      usedPercent: 100,
      windowMinutes: 300,
      resetsAt,
      resetDescription: null
    }
  })
  const model = (agent: string, choice?: string, agy?: AntigravitySwitchAccount[]) =>
    accountMenuModel({
      agent,
      choice,
      accounts: {
        claude: { accounts: [], activeAccountId: null },
        codex,
        rateLimits: null
      },
      usage: createEmptyRateLimitState({
        codex: reading('codex', 'ok'),
        inactiveCodexAccounts: [
          {
            accountId: 'side',
            rateLimits: spent(10_000),
            updatedAt: 1,
            isFetching: false
          }
        ]
      }),
      display: 'used',
      now: 0,
      locale: 'en',
      t: translate,
      antigravityAccounts: agy ?? [
        { id: 'home', label: 'Home', selected: true },
        { id: 'job', label: 'Job', selected: false }
      ]
    })

  it('lists every Codex account as its own row, the host selection badged', () => {
    const rows = model('codex').rows
    expect(rows.map((row) => [row.label, Boolean(row.isDefault)])).toEqual([
      ['me', false],
      ['Work', true],
      ['side', false]
    ])
    expect(rows[1]?.target).toEqual({
      agent: 'codex',
      accountChoice: 'work',
      accountLabel: 'Work'
    })
    expect(rows[2]?.disabled).toBe(true)
    expect(rows[2]?.usage?.spentUntil).toBe(10_000)
  })

  it('reads a window that is spent with no reset time as full, and never as back at some hour', () => {
    const usage = switchRowUsage(
      { ...spent(1), session: { ...spent(1).session!, resetsAt: null } },
      'used',
      0,
      'en',
      translate
    )
    expect(usage).toEqual({
      window: '5h',
      usedPercent: 100,
      text: 'Limit reached',
      limit: 'Limit reached'
    })
  })

  it('has no usage to draw for an account without a reading', () => {
    expect(switchRowUsage(null, 'used', 0, 'en', translate)).toBeUndefined()
  })

  it('shows a chat pinned to a login listed under another row as that row', () => {
    const accounts = {
      claude: { accounts: [], activeAccountId: null },
      codex: { ...codex, systemDefault: { ...codex.systemDefault, email: 'w@example.com' } },
      rateLimits: null
    }
    const m = accountMenuModel({
      agent: 'codex',
      choice: 'system',
      accounts,
      usage: null,
      display: 'used',
      now: 0,
      locale: 'en',
      t: translate
    })
    expect(m.currentLabel).toBe('Work')
  })

  it('leaves the signed-out system login out of the Codex accounts', () => {
    const result = accountMenuModel({
      agent: 'codex',
      choice: undefined,
      accounts: {
        claude: { accounts: [], activeAccountId: null },
        codex: {
          ...codex,
          activeAccountId: null,
          systemDefault: { ...codex.systemDefault, hasAuth: false }
        },
        rateLimits: null
      },
      usage: null,
      display: 'used',
      now: 0,
      locale: 'en',
      t: translate
    })
    expect(result.rows.map((row) => row.label)).toEqual(['Work', 'side'])
  })

  it('shows a Codex chat on its own account and names the pill after it', () => {
    const m = model('codex', 'side')
    expect(m.value).toBe('codex:side')
    expect(m.currentLabel).toBe('side')
    // The chat's own row never blocks, even when that account is spent.
    expect(m.rows.find((row) => row.value === 'codex:side')?.disabled).toBe(false)
  })

  it('lists Antigravity accounts; picking another selects it on the host for every chat', () => {
    const m = model('antigravity')
    const rows = m.rows.filter((row) => row.agent === 'antigravity')
    expect(rows.map((row) => row.label)).toEqual(['Home', 'Job'])
    expect(m.value).toBe('antigravity:home')
    expect(m.currentLabel).toBe('Home')
    expect(rows[1]).toMatchObject({
      agySelect: 'job',
      description: 'Switches all Antigravity chats',
      target: { agent: 'antigravity' }
    })
    expect(rows[0]?.agySelect).toBeUndefined()
  })

  it("lists agy's main login beside saved accounts, selectable without a host select", () => {
    const m = model('antigravity', undefined, [
      {
        id: '__agy-main-login__',
        label: 'main@x.com',
        selected: true,
        main: true
      },
      { id: 'job', label: 'Job', selected: false }
    ])
    const rows = m.rows.filter((row) => row.agent === 'antigravity')
    expect(rows.map((row) => row.label)).toEqual(['main@x.com', 'Job'])
    expect(rows[0]?.agySelect).toBeUndefined()
    expect(rows[1]?.agySelect).toBe('job')
  })
})

describe('accountMenuModel 9router', () => {
  const input = {
    agent: 'claude',
    choice: undefined,
    accounts: null,
    display: 'used' as const,
    now: 0,
    locale: 'en',
    t: translate,
    usage: null
  }

  it('offers 9router beside Claude and selects it by account choice', () => {
    const off = accountMenuModel(input)
    const row = off.rows.find((r) => r.value === 'claude:9router')
    expect(row?.target).toEqual({ agent: 'claude', accountChoice: '9router' })
    expect(off.value).not.toBe('claude:9router')
    const on = accountMenuModel({ ...input, choice: '9router' })
    expect(on.value).toBe('claude:9router')
    expect(on.currentLabel).toBe('9router')
    expect(row?.group).toBe('agent')
    expect(row?.nineRouter).toBe(true)
    expect(row?.destination).toBe('9router')
  })
  it('is offered only for Claude, and nothing is in use while the agent is only picked', () => {
    expect(accountMenuModel({ ...input, agent: 'codex' }).rows).toHaveLength(1)
    const picked = accountMenuModel({ ...input, choice: '9router', pending: true })
    expect(picked.value).toBe('claude:9router')
    expect(picked.rows.some((row) => row.description)).toBe(false)
  })
  it('offers the own login as a way back from 9router once the accounts are known', () => {
    const own = (accounts: Parameters<typeof accountMenuModel>[0]['accounts']) =>
      accountMenuModel({ ...input, accounts, choice: '9router', pending: true }).rows[0]
    expect(own(null)?.disabled).toBe(true)
    expect(
      own({
        claude: { accounts: [], activeAccountId: null },
        codex: { accounts: [], activeAccountId: null },
        rateLimits: null
      })
    ).toMatchObject({ disabled: false, target: { agent: 'claude', accountChoice: 'system' } })
  })
})

describe('composerAccountView', () => {
  const stamp = { createdAt: 0, updatedAt: 0, lastAuthenticatedAt: 0 }
  const codexModel = (names: string[] | null, loggedIn = true) =>
    accountMenuModel({
      agent: 'codex',
      choice: undefined,
      accounts: names && {
        claude: { accounts: [], activeAccountId: null },
        codex: {
          accounts: names.map((id) => ({ id, email: `${id}@example.com`, ...stamp })),
          activeAccountId: names[0] ?? null,
          systemDefault: {
            hasAuth: loggedIn,
            authKind: 'oauth',
            email: 'me@example.com',
            providerAccountId: null,
            workspaceLabel: null
          }
        },
        rateLimits: null
      },
      usage: null,
      display: 'used',
      now: 0,
      locale: 'en',
      t: translate
    })
  const view = (
    names: string[] | null,
    rest: Partial<Parameters<typeof composerAccountView>[0]> = {}
  ) =>
    composerAccountView({
      model: codexModel(names),
      read: 'ready',
      agentName: 'Codex',
      t: translate,
      ...rest
    })

  it('names a single account without offering a choice', () => {
    expect(view(null, { model: codexModel(['work'], false) })).toMatchObject({
      label: 'work',
      choosable: false,
      notice: null
    })
  })

  it('says the list is loading instead of showing nothing', () => {
    expect(view(null, { read: 'loading' })).toMatchObject({ label: null, read: 'loading' })
  })

  it("never shows the host's default while the chat's own account is unknown", () => {
    expect(view(['work', 'side'], { choiceLoading: true })).toMatchObject({ label: null, rows: [] })
  })

  it('still names an account when the list could not be read', () => {
    expect(view(null, { read: 'failed' })).toMatchObject({ label: 'Host account', read: 'failed' })
  })

  it('never names the host account for a chat pinned to an account that is not listed', () => {
    expect(view(null, { read: 'failed', pinned: { name: null } })).toMatchObject({
      label: 'Account unavailable',
      rows: []
    })
    expect(view(null, { read: 'failed', choiceLoading: true }).label).toBe('Account unavailable')
  })

  it('names the account an older server uses and why it is fixed', () => {
    const old = view(['work', 'side'], { lock: 'serverOld' })
    expect(old.choosable).toBe(false)
    expect(old.notice).toContain('Codex runs on work')
  })
})
