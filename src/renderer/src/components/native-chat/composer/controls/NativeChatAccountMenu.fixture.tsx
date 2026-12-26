import { useState } from 'react'
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { i18n, loadRendererUiLanguage } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import {
  fixtureAccountUsage,
  fixtureCodexAccounts,
  fixtureCodexUsage,
  fixtureProviderAccounts
} from '../../../../component-fixtures/fixture-provider-accounts'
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
  tall = false
}: MenuState): React.JSX.Element {
  const [now] = useState(Date.now)
  const accountSwitch: NativeChatAccountSwitch = {
    agent,
    busy,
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

/** Codex's accounts by name, one of them spent. */
export const codexAccounts = defineFixture({
  width: 420,
  render: () => (
    <Menu
      agent="codex"
      choice="codex-client"
      accounts={fixtureCodexAccounts}
      usage={fixtureCodexUsage}
    />
  ),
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
