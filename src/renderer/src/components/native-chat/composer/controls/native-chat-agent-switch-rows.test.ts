import { describe, expect, it } from 'vitest'
import type { AntigravitySwitchAccount } from './native-chat-agent-switch-account-rows'
import { translate } from '@/i18n/i18n'
import { createEmptyRateLimitState } from '../../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type { ProviderRateLimits } from '../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { agentSwitchMenuModel } from './native-chat-agent-switch-rows'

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

describe('agentSwitchMenuModel provider filter', () => {
  const base = {
    agent: 'claude',
    agents: ['claude', 'codex', 'pi', 'kimi', 'grok', 'copilot'],
    choice: undefined,
    accounts: null,
    display: 'used' as const,
    now: 0,
    locale: 'en',
    t: translate,
    usage: createEmptyRateLimitState({
      kimi: reading('kimi', 'unavailable'),
      grok: reading('grok', 'unavailable'),
      codex: reading('codex', 'ok')
    }),
    installed: (agent: string) => ['claude', 'codex', 'kimi', 'grok', 'copilot'].includes(agent)
  }
  const agentsOf = (rows: { agent: string }[]): string[] => [...new Set(rows.map((r) => r.agent))]

  it('offers only installed agents not known to be signed out, and counts the rest', () => {
    const model = agentSwitchMenuModel(base)
    // pi: no CLI; kimi/grok: CLI but signed out; copilot: CLI, no sign-in signal.
    expect(agentsOf(model.rows)).toEqual(['claude', 'codex', 'copilot'])
    expect(model.hiddenCount).toBe(3)
  })

  it('keeps the current agent and a working login without a CLI; show all lists everything', () => {
    const model = agentSwitchMenuModel({
      ...base,
      agent: 'pi',
      usage: createEmptyRateLimitState({ grokAuthConfigured: true }),
      installed: (agent: string) => agent === 'claude'
    })
    expect(agentsOf(model.rows)).toEqual(['claude', 'pi', 'grok'])
    expect(agentsOf(agentSwitchMenuModel({ ...base, showAll: true }).rows)).toHaveLength(6)
  })

  it('hides nothing while the inventory and readings load', () => {
    const model = agentSwitchMenuModel({
      ...base,
      usage: null,
      installed: () => null
    })
    expect(model.hiddenCount).toBe(0)
  })
})

describe('agentSwitchMenuModel Claude accounts', () => {
  const stamp = { createdAt: 0, updatedAt: 0, lastAuthenticatedAt: 0 }
  const claude = (activeAccountId: string | null, systemDefaultEmail?: string) => ({
    accounts: [
      {
        id: 'beyond',
        email: 'b@example.com',
        displayName: 'Beyond',
        authMethod: 'subscription-oauth' as const,
        ...stamp
      }
    ],
    activeAccountId,
    ...(systemDefaultEmail ? { systemDefaultEmail, systemDefaultDisplayName: 'ProOps' } : {})
  })
  const model = (accounts: ReturnType<typeof claude>, choice?: string) =>
    agentSwitchMenuModel({
      agent: 'claude',
      agents: ['claude'],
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
      ['ProOps', true, true],
      ['Beyond', false, false],
      ['9router', false, false]
    ])
    expect(m.currentLabel).toBe('ProOps')
    expect(m.rows[0]?.target).toEqual({
      agent: 'claude',
      accountChoice: 'system'
    })
  })

  it("follows the host's saved selection; a pinned chat keeps the badge on the default", () => {
    expect(summary(model(claude('beyond', 'p@example.com')))).toEqual([
      ['ProOps', false, false],
      ['Beyond', true, true],
      ['9router', false, false]
    ])
    const pinned = model(claude(null, 'p@example.com'), 'beyond')
    expect(summary(pinned)).toEqual([
      ['ProOps', false, true],
      ['Beyond', true, false],
      ['9router', false, false]
    ])
    expect(pinned.currentLabel).toBe('Beyond')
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

describe('agentSwitchMenuModel host account names', () => {
  const model = (agent: string, accountLabels?: Partial<Record<string, string>>) =>
    agentSwitchMenuModel({
      agent,
      agents: ['claude', 'antigravity', 'opencode'],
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
    expect(named.currentLabel).toBe('Antigravity · Home')
    expect(named.rows.find((r) => r.agent === 'opencode')?.label).toBe('Host account')
  })

  it('says Host account while the name is unknown', () => {
    expect(model('antigravity').currentLabel).toBe('Antigravity · Host account')
  })
})

describe('agentSwitchMenuModel Codex and Antigravity accounts', () => {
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
    agentSwitchMenuModel({
      agent,
      agents: ['claude', 'codex', 'antigravity'],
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
    const rows = model('claude').rows.filter((row) => row.agent === 'codex')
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

  it('offers a managed Codex login when the system login is signed out', () => {
    const result = agentSwitchMenuModel({
      agent: 'claude',
      agents: ['claude', 'codex', 'pi'],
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
      usage: createEmptyRateLimitState({
        codex: reading('codex', 'unavailable')
      }),
      installed: () => false,
      display: 'used',
      now: 0,
      locale: 'en',
      t: translate
    })
    expect(result.rows.filter((row) => row.agent === 'codex').map((row) => row.label)).toEqual([
      'Work',
      'side'
    ])
    expect(result.hiddenCount).toBe(1)
  })

  it('shows a Codex chat on its own account and names the pill after it', () => {
    const m = model('codex', 'side')
    expect(m.value).toBe('codex:side')
    expect(m.currentLabel).toBe('Codex · side')
    // The chat's own row never blocks, even when that account is spent.
    expect(m.rows.find((row) => row.value === 'codex:side')?.disabled).toBe(false)
  })

  it('lists Antigravity accounts; picking another selects it on the host for every chat', () => {
    const m = model('antigravity')
    const rows = m.rows.filter((row) => row.agent === 'antigravity')
    expect(rows.map((row) => row.label)).toEqual(['Home', 'Job'])
    expect(m.value).toBe('antigravity:home')
    expect(m.currentLabel).toBe('Antigravity · Home')
    expect(rows[1]).toMatchObject({
      agySelect: 'job',
      description: 'Switches all Antigravity chats',
      target: { agent: 'antigravity' }
    })
    expect(rows[0]?.agySelect).toBeUndefined()
  })

  it("lists agy's main login beside saved accounts, selectable without a host select", () => {
    const m = model('claude', undefined, [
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

describe('agentSwitchMenuModel 9router', () => {
  const input = {
    agent: 'claude',
    agents: ['claude', 'codex'],
    choice: undefined as string | undefined,
    accounts: null,
    display: 'used' as const,
    now: 0,
    locale: 'en',
    t: translate,
    usage: null
  }

  it('offers 9router beside Claude and selects it by account choice', () => {
    const off = agentSwitchMenuModel(input)
    const row = off.rows.find((r) => r.value === 'claude:9router')
    expect(row?.target).toEqual({ agent: 'claude', accountChoice: '9router' })
    expect(off.value).not.toBe('claude:9router')
    const on = agentSwitchMenuModel({ ...input, choice: '9router' })
    expect(on.value).toBe('claude:9router')
    expect(on.currentLabel).toBe('9router')
    // Its own agent: not in Claude's account group, and its own menu section.
    expect(row?.group).toBe('agent')
    expect(row?.nineRouter).toBe(true)
    expect(row?.destination).toBe('9router')
  })
})
