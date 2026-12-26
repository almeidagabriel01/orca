import { useState } from 'react'
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { i18n, loadRendererUiLanguage } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import {
  fixtureAccountUsage,
  fixtureProviderAccounts
} from '../../../../component-fixtures/fixture-provider-accounts'
import type {
  SessionOptionDescriptor,
  SessionOptionsSurface
} from '../../../../../../shared/native-chat/input/native-chat-session-options'
import type { NativeChatHarnessSwitchControl } from '../../session/options/structured/use-native-chat-harness-switch'
import { NativeChatComposerActions } from './NativeChatComposerActions'
import { NativeChatAccountMenuView } from './NativeChatAccountMenu'
import type { AntigravitySwitchAccount } from './native-chat-agent-switch-account-rows'
import type { ProviderAccountsSnapshot } from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import type { RateLimitState } from '../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type {
  NativeChatAccountControl,
  NativeChatAccountSwitch
} from '../../session/options/structured/use-structured-chat-account'

type MenuState = {
  /** The host's roster and readings haven't loaded. */
  loading?: boolean
  agent: string
  busy?: boolean
  choice?: string
  /** Minutes until Orca's automatic continue, when one is scheduled. */
  autoIn?: number
  accountLabels?: Partial<Record<string, string>>
  /** The host refuses the switch because a turn runs that this client hasn't seen. */
  hostTurnRunning?: boolean
  accounts?: ProviderAccountsSnapshot
  usage?: (now: number) => RateLimitState
  antigravityAccounts?: AntigravitySwitchAccount[]
  tall?: boolean
  /** The agent is only picked for the next message. */
  pending?: boolean
}

function Menu({
  loading = false,
  agent,
  busy = false,
  choice,
  autoIn,
  accountLabels,
  hostTurnRunning = false,
  accounts = fixtureProviderAccounts,
  usage = fixtureAccountUsage,
  antigravityAccounts,
  tall = false,
  pending = false
}: MenuState): React.JSX.Element {
  const [now] = useState(Date.now)
  const accountSwitch: NativeChatAccountSwitch = {
    agent,
    busy,
    ...(pending ? { pending: true as const } : {}),
    switchTo: async () => (hostTurnRunning ? 'turnRunning' : 'switched')
  }
  const control: NativeChatAccountControl = { target: { kind: 'local' }, choice, accountSwitch }
  return (
    <div
      className={`native-chat-appearance flex ${tall ? 'h-[42rem]' : 'h-104'} items-end bg-background p-4 text-chat-foreground`}
    >
      <NativeChatAccountMenuView
        control={control}
        accountSwitch={accountSwitch}
        variant="pill"
        accounts={loading ? null : accounts}
        usage={loading ? null : usage(now)}
        autoContinueAt={autoIn === undefined ? null : now + autoIn * 60_000}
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

/** Codex's accounts by name, one of them spent. */
export const codexAccounts = defineFixture({
  width: 420,
  render: () => (
    <Menu agent="codex" choice="codex-client" accounts={codexRoster} usage={codexUsage} />
  ),
  interact: openMenu
})

/** Codex picked for a Claude chat's next message: nothing is in use yet. */
export const codexPicked = defineFixture({
  width: 420,
  render: () => <Menu pending agent="codex" accounts={codexRoster} usage={codexUsage} />,
  interact: openMenu
})

export const antigravityAccounts = defineFixture({
  width: 420,
  render: () => (
    <Menu
      agent="antigravity"
      antigravityAccounts={[
        { id: 'agy-home', label: 'Home', selected: true },
        { id: 'agy-job', label: 'Job', selected: false }
      ]}
    />
  ),
  interact: openMenu
})

const composerSnapshot = (permission: string): SessionOptionDescriptor[] => [
  {
    id: 'permissionMode',
    label: 'Permissions',
    category: 'mode',
    transport: 'agent-session',
    valueSource: 'applied',
    settable: true,
    kind: {
      type: 'select',
      currentValue: permission,
      settingsAgent: 'claude',
      choices: ['ask', 'accept-edits', 'auto', 'full-access'].map((value) => ({
        value,
        label: value
      }))
    }
  },
  {
    id: 'model',
    label: 'Model',
    category: 'model',
    transport: 'agent-session',
    valueSource: 'applied',
    settable: true,
    kind: {
      type: 'select',
      currentValue: 'claude-opus-4-6',
      choices: [{ value: 'claude-opus-4-6', label: 'Opus 4.6' }]
    }
  }
]

/** The composer's row: the account beside the model menu. */
function Composer({
  picked,
  permission = 'ask',
  choice
}: {
  picked?: boolean
  permission?: string
  choice?: string
}): React.JSX.Element {
  const snapshot = composerSnapshot(permission)
  const surface: SessionOptionsSurface = {
    getSnapshot: () => snapshot,
    subscribe: () => () => {},
    setOption: async () => ({ snapshot }),
    invokeAction: async () => ({ snapshot })
  }
  const target = { kind: 'local' as const }
  const harnessSwitch: NativeChatHarnessSwitchControl = {
    activeAgent: 'claude',
    selectedAgent: picked ? 'codex' : 'claude',
    switching: false,
    target,
    entries: [],
    switchTo: async () => true,
    pendingSwitch: picked ? { agent: 'codex', model: 'gpt-6.2-sol' } : null,
    ...(picked
      ? {
          targetModelLabel: 'GPT-6.2-Sol',
          pickedTargetSelection: { agent: 'codex', accountChoice: 'codex-client' },
          chooseAccount: async () => true
        }
      : {})
  }
  return (
    <div className="native-chat-appearance flex h-104 flex-col justify-end bg-chat-pane p-3">
      <div
        data-composer-field
        className="rounded-xl border border-chat-composer-border bg-chat-composer-surface p-1.5"
      >
        <NativeChatComposerActions
          attachDisabled={false}
          dictationDisabled
          sendDisabled={false}
          hasDraft
          isWorking={false}
          isDictating={false}
          isDictationHoldMode={false}
          onAttach={() => {}}
          onDictationToggle={() => {}}
          onDictationHoldStart={() => {}}
          onDictationHoldEnd={() => {}}
          onSend={() => {}}
          sessionOptionsSurface={surface}
          sessionOptionsSnapshot={snapshot}
          harnessSwitch={harnessSwitch}
          agent="claude"
          chatAccount={{
            target,
            choice,
            accountSwitch: { agent: 'claude', busy: false, switchTo: async () => 'switched' }
          }}
        />
      </div>
    </div>
  )
}

const composer = (
  props: Parameters<typeof Composer>[0],
  width = 560,
  interact?: (frame: HTMLElement) => Promise<void>
) =>
  defineFixture({
    width,
    store: { rateLimits: codexUsage(Date.now()) },
    setup: () => {
      window.api.claudeAccounts.list = async () => codexRoster.claude
      window.api.codexAccounts.list = async () => codexRoster.codex
    },
    render: () => <Composer {...props} />,
    interact: async (frame) => {
      await wait(200)
      await interact?.(frame)
    }
  })

const openAccount = async (frame: HTMLElement): Promise<void> => {
  const pill = frame.querySelector<HTMLElement>('[data-composer-control="account"]')
  if (pill) {
    await openMenu(pill)
  }
}

export const composerAccount = composer({})
export const composerAccountOpen = composer({}, 560, openAccount)
export const composerPickedAgentOpen = composer({ picked: true }, 560, openAccount)
export const composerPickedAgentNarrow = composer({ picked: true }, 330)
export const composerPickedAgentNeedsPermission = composer({
  picked: true,
  permission: 'accept-edits'
})
/** On 9router the account stays, so the chat can leave it. */
export const composerOnNineRouter = composer({ choice: '9router' })
