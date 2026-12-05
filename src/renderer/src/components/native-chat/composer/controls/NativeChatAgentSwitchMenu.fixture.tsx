import { useState } from 'react'
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { i18n, loadRendererUiLanguage } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import {
  fixtureAccountUsage,
  fixtureProviderAccounts
} from '../../../../component-fixtures/fixture-provider-accounts'
import { NativeChatAgentSwitchMenuView } from './NativeChatAgentSwitchMenu'
import type { AntigravitySwitchAccount } from './native-chat-agent-switch-account-rows'
import type { ProviderAccountsSnapshot } from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import type { RateLimitState } from '../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type {
  NativeChatAccountControl,
  NativeChatAgentSwitch
} from '../../session/options/structured/use-structured-chat-account'

type MenuState = {
  /** The host's roster and readings haven't loaded. */
  loading?: boolean
  agent: string
  busy?: boolean
  choice?: string
  /** Minutes until Orca's automatic continue, when one is scheduled. */
  autoIn?: number
  agents?: string[]
  installed?: (agent: string) => boolean | null
  accountLabels?: Partial<Record<string, string>>
  /** The host refuses the switch because a turn runs that this client hasn't seen. */
  hostTurnRunning?: boolean
  accounts?: ProviderAccountsSnapshot
  usage?: (now: number) => RateLimitState
  antigravityAccounts?: AntigravitySwitchAccount[]
  tall?: boolean
  /** A new project chat, before it starts. */
  unstarted?: boolean
}

const BUILT_IN_AGENTS = ['claude', 'codex']

function Menu({
  loading = false,
  agent,
  busy = false,
  choice,
  autoIn,
  agents = BUILT_IN_AGENTS,
  installed,
  accountLabels,
  hostTurnRunning = false,
  accounts = fixtureProviderAccounts,
  usage = fixtureAccountUsage,
  antigravityAccounts,
  tall = false,
  unstarted = false
}: MenuState): React.JSX.Element {
  const [now] = useState(Date.now)
  const agentSwitch: NativeChatAgentSwitch = {
    agent,
    agents,
    busy,
    ...(unstarted ? { unstarted: true as const } : {}),
    switchTo: async () => (hostTurnRunning ? 'turnRunning' : 'switched')
  }
  const control: NativeChatAccountControl = { target: { kind: 'local' }, choice, agentSwitch }
  return (
    <div
      className={`native-chat-appearance flex ${tall ? 'h-[42rem]' : 'h-104'} items-end bg-background p-4 text-chat-foreground`}
    >
      <NativeChatAgentSwitchMenuView
        control={control}
        agentSwitch={agentSwitch}
        variant="pill"
        accounts={loading ? null : accounts}
        usage={loading ? null : usage(now)}
        autoContinueAt={autoIn === undefined ? null : now + autoIn * 60_000}
        installed={installed}
        accountLabels={accountLabels}
        antigravityAccounts={antigravityAccounts}
        onSelectAntigravity={async () => true}
      />
    </div>
  )
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const openMenu = async (frame: HTMLElement): Promise<void> => {
  frame
    .querySelector('button')
    ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
  await wait(50)
}

/** Follows the computer's default (Work): its row is marked, in use and badged "default". */
export const idle = defineFixture({
  width: 420,
  render: () => <Menu agent="claude" />,
  interact: openMenu
})

export const pinnedPersonal = defineFixture({
  width: 420,
  render: () => <Menu agent="claude" choice="personal" />,
  interact: openMenu
})

/** Claude on 9router: its row is marked and in use. */
export const nineRouter = defineFixture({
  width: 420,
  render: () => <Menu agent="claude" choice="9router" />,
  interact: openMenu
})

export const accountsLoading = defineFixture({
  width: 420,
  render: () => <Menu loading agent="claude" />,
  interact: openMenu
})

export const codexCurrent = defineFixture({
  width: 420,
  render: () => <Menu agent="codex" />,
  interact: openMenu
})

export const autoContinueScheduled = defineFixture({
  width: 420,
  render: () => <Menu agent="claude" choice="work" autoIn={134.5} />,
  interact: openMenu
})

export const busy = defineFixture({
  width: 420,
  render: () => <Menu agent="claude" busy />,
  interact: openMenu
})

export const busyConfirm = defineFixture({
  width: 420,
  render: () => <Menu agent="claude" busy />,
  interact: async (frame) => {
    await openMenu(frame)
    const rows = document.querySelectorAll<HTMLElement>(
      '[role="menuitemradio"][aria-checked="false"]:not([data-disabled])'
    )
    ;[...rows].find((row) => row.textContent?.includes('Personal'))?.click()
    await wait(50)
  }
})

// Rendered in pt-BR, so its times read on a 24-hour clock.
export const autoContinueScheduledPtBr = defineFixture({
  width: 420,
  setup: () => {
    useAppStore.setState((app) => ({
      settings: app.settings && { ...app.settings, uiLanguage: 'pt' }
    }))
  },
  render: () => <Menu agent="claude" choice="work" autoIn={134.5} />,
  interact: async (frame) => {
    await i18n.changeLanguage(await loadRendererUiLanguage('pt'))
    await wait(50)
    await openMenu(frame)
  }
})

// A host that registered every chat agent but has only Claude and Codex installed.
const MANY_AGENTS = [
  'claude',
  'codex',
  'pi',
  'grok',
  'opencode',
  'opencode2',
  'omp',
  'antigravity',
  'copilot',
  'kimi',
  'cursor'
]
const manyProviders = (
  <Menu agent="claude" agents={MANY_AGENTS} installed={(id) => id === 'claude' || id === 'codex'} />
)

/** Only installed, signed-in providers, then a quiet way to list the rest. */
export const installedOnly = defineFixture({
  width: 420,
  render: () => manyProviders,
  interact: openMenu
})

export const showAllProviders = defineFixture({
  width: 420,
  render: () => manyProviders,
  interact: async (frame) => {
    await openMenu(frame)
    ;[...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      .find((item) => item.textContent?.includes('Show all providers'))
      ?.click()
    await wait(50)
  }
})

/** An Antigravity chat named by its host account ("Home"), not "Host account". */
export const antigravityNamed = defineFixture({
  width: 420,
  render: () => (
    <Menu
      agent="antigravity"
      agents={['claude', 'codex', 'antigravity']}
      installed={() => true}
      accountLabels={{ antigravity: 'Home' }}
    />
  ),
  interact: openMenu
})

/** Picked while idle here, but the host had a turn running: it asks to stop instead of a toast. */
export const hostRefusedTurnRunning = defineFixture({
  width: 420,
  render: () => <Menu agent="claude" hostTurnRunning />,
  interact: async (frame) => {
    await openMenu(frame)
    const rows = document.querySelectorAll<HTMLElement>(
      '[role="menuitemradio"][aria-checked="false"]:not([data-disabled])'
    )
    ;[...rows].find((row) => row.textContent?.includes('Personal'))?.click()
    await wait(100)
  }
})

const stamp = { createdAt: 0, updatedAt: 0, lastAuthenticatedAt: 0 }
const codexRoster: ProviderAccountsSnapshot = {
  ...fixtureProviderAccounts,
  codex: {
    accounts: [
      {
        id: 'codex-main',
        email: 'dev@example.com',
        displayName: 'Dev',
        ...stamp
      },
      {
        id: 'codex-client',
        email: 'client@example.com',
        displayName: 'Client',
        ...stamp
      }
    ],
    activeAccountId: 'codex-main',
    systemDefault: {
      hasAuth: true,
      authKind: 'oauth',
      email: 'me@example.com',
      providerAccountId: null,
      workspaceLabel: null
    }
  }
}
const codexUsage = (now: number): RateLimitState => {
  const base = fixtureAccountUsage(now)
  const other = (used: number) =>
    base.codex && {
      ...base.codex,
      session: base.codex.session && {
        ...base.codex.session,
        usedPercent: used
      }
    }
  return {
    ...base,
    inactiveCodexAccounts: [
      {
        accountId: 'codex-system-default',
        rateLimits: other(57),
        updatedAt: now,
        isFetching: false
      },
      {
        accountId: 'codex-client',
        rateLimits: other(3),
        updatedAt: now,
        isFetching: false
      }
    ]
  }
}

/** Each provider in its own section: Claude's, Codex's and Antigravity's accounts by name. */
export const providerSections = defineFixture({
  width: 420,
  render: () => (
    <Menu
      tall
      agent="codex"
      choice="codex-client"
      agents={['claude', 'codex', 'antigravity']}
      installed={() => true}
      accounts={codexRoster}
      usage={codexUsage}
      antigravityAccounts={[
        { id: 'agy-home', label: 'Home', selected: true },
        { id: 'agy-job', label: 'Job', selected: false }
      ]}
    />
  ),
  interact: openMenu
})

/** A new project chat: the bot's full menu, every installed provider with its accounts. */
export const newProjectChat = defineFixture({
  width: 420,
  render: () => <Menu unstarted tall agent="claude" agents={['claude', 'codex', 'antigravity']} />,
  interact: openMenu
})
