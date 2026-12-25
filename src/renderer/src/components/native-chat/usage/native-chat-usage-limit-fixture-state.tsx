import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type {
  NativeChatMessage,
  NativeChatTextBlock
} from '../../../../../shared/native-chat/native-chat-types'
import type { AgentSessionUsageLimitWindow } from '../../../../../shared/agent-session/failures/agent-session-usage-limit'
import { ProviderAccountChatButton } from '@/components/status-bar/accounts/ProviderAccountChatButton'
import { NativeChatAccountMenuView } from '../composer/controls/NativeChatAccountMenu'
import {
  fixtureAccountUsage,
  fixtureProviderAccounts
} from '../../../component-fixtures/fixture-provider-accounts'
import {
  NativeChatOrcaStopContext,
  type NativeChatOrcaStopView
} from '../messages/notices/native-chat-orca-stop-context'
import { UsageLimitActionsContext, type UsageLimitActions } from './NativeChatUsageLimitActions'
import type { NativeChatUsageLimitAutoContinueState } from './native-chat-usage-limit-auto-continue-setting'

// Dev-only: the usage-limit stop the fixtures seed, shared by the row's and the composer's fixtures.
const MINUTE = 60_000
// Half a minute past each whole minute, so a countdown label never sits on a flip while rendering.
const OFFSET = 30_000

export type UsageLimitFixtureState = {
  agent: 'Codex' | 'Claude' | 'Antigravity'
  window?: AgentSessionUsageLimitWindow
  /** Minutes until the provider's reset; undefined for an unknown reset. */
  resetIn?: number
  /** Minutes until Orca's own continue, when it differs from the reset. */
  autoSwitch?: boolean
  autoIn?: number
  auto?: 'off' | 'scheduled' | 'cancelled'
  account?: 'switch' | 'loading'
  handOff?: 'ready' | 'preparing' | 'none'
  /** The host can move this chat to another account in place. */
  accountSwitch?: true
  /** Another agent is picked for the next message. */
  picked?: true
  frame?: boolean
  /** The account a switch moved the chat to, itself out of quota for this many minutes. */
  limitedAccount?: { email: string; resetIn: number }
}

export function usageLimitFixtureBlock(
  state: UsageLimitFixtureState,
  now: number
): NativeChatTextBlock {
  const resetsAt = state.resetIn === undefined ? undefined : now + state.resetIn * MINUTE + OFFSET
  return {
    type: 'text',
    tone: 'warning',
    text: `${state.agent} hit its usage limit.`,
    usageLimitTurnItemId: 'cut-turn',
    failure: {
      kind: 'usageLimitReached',
      // A provider that names neither leaves the limit out entirely.
      ...(state.window || resetsAt !== undefined
        ? {
            usageLimit: {
              ...(state.window ? { window: state.window } : {}),
              ...(resetsAt !== undefined ? { resetsAt } : {})
            }
          }
        : {})
    },
    ...(state.frame
      ? {
          providerFrame: {
            provider: state.agent.toLowerCase(),
            kind: 'notification:error',
            payload: {
              head: '{"error":{"type":"usage_limit_reached","resets_in_seconds":8040}}',
              byteLength: 66,
              digest: 'fixture',
              truncated: false
            }
          }
        }
      : {})
  }
}

/** The stop's notice as the chat's last message, for the dock card to find. */
export function usageLimitFixtureMessages(block: NativeChatTextBlock): NativeChatMessage[] {
  return [
    {
      id: 'fixture-usage-limit',
      role: 'system',
      blocks: [block],
      timestamp: null,
      source: 'transcript'
    }
  ]
}

function autoState(
  state: UsageLimitFixtureState,
  now: number,
  cancel: () => void
): NativeChatUsageLimitAutoContinueState | null {
  if (!state.auto || (state.resetIn === undefined && state.autoIn === undefined)) {
    return null
  }
  return state.auto === 'scheduled'
    ? {
        kind: 'scheduled',
        resetsAt: now + (state.autoIn ?? state.resetIn ?? 0) * MINUTE + OFFSET,
        cancel
      }
    : { kind: state.auto }
}

/** The host's stop view and the row's actions for one seeded stop; `children` gets its block. */
export function UsageLimitFixtureProviders({
  state,
  active,
  children
}: {
  state: UsageLimitFixtureState
  active: boolean
  children: (block: NativeChatTextBlock) => ReactNode
}): ReactNode {
  const [now] = useState(Date.now)
  // Continue ends the stop and a cancel clears the schedule, so the built fixture can be clicked through.
  const [stopped, setStopped] = useState(active)
  const [auto, setAuto] = useState(state.auto)
  const view = useMemo<NativeChatOrcaStopView>(
    () => ({
      hostLabel: null,
      remoteHost: false,
      continueAvailable: false,
      offeredTurnItemId: null,
      continueNow: () => {},
      usageLimitTurnItemId: stopped ? 'cut-turn' : null,
      usageLimitAutoContinue: autoState({ ...state, auto }, now, () => setAuto('cancelled')),
      ...(state.limitedAccount
        ? {
            usageLimitLimitedAccount: state.limitedAccount.email,
            usageLimitContinueAt: now + state.limitedAccount.resetIn * MINUTE + OFFSET
          }
        : {}),
      continueUsageLimit: () => setStopped(false)
    }),
    [stopped, state, auto, now]
  )
  const actions = useMemo<UsageLimitActions>(
    () => ({
      canAutoSwitch: state.autoSwitch,
      showAutoSwitchLabel: state.agent === 'Codex',
      account:
        state.account === undefined ? null : (
          <ProviderAccountChatButton
            provider={state.agent === 'Antigravity' ? 'antigravity' : 'claude'}
            target={{ kind: 'local' }}
            disabled={state.account === 'loading'}
            busy={state.account === 'loading'}
          />
        ),
      ...(state.picked ? { pickedAgent: { blocked: false } } : {}),
      disabled: state.handOff === 'preparing' || state.account === 'loading',
      preparing: state.handOff === 'preparing',
      ...(state.handOff === 'none' ? {} : { handOff: () => {} }),
      ...(state.accountSwitch
        ? {
            accountSwitch: (prominent: boolean) => (
              <SwitchNow
                agent={state.agent}
                prominent={prominent}
                now={now}
                autoContinueAt={view.usageLimitAutoContinue}
              />
            )
          }
        : {})
    }),
    [state, now, view.usageLimitAutoContinue]
  )
  const block = useMemo(() => usageLimitFixtureBlock(state, now), [state, now])
  return (
    <NativeChatOrcaStopContext.Provider value={view}>
      <UsageLimitActionsContext.Provider value={actions}>
        {children(block)}
      </UsageLimitActionsContext.Provider>
    </NativeChatOrcaStopContext.Provider>
  )
}

function SwitchNow({
  agent,
  prominent,
  now,
  autoContinueAt
}: {
  agent: UsageLimitFixtureState['agent']
  prominent: boolean
  now: number
  autoContinueAt: NativeChatOrcaStopView['usageLimitAutoContinue']
}): React.JSX.Element {
  const accountSwitch = {
    agent: agent === 'Claude' ? 'claude' : 'codex',
    busy: false,
    switchTo: async () => 'switched' as const
  }
  return (
    <NativeChatAccountMenuView
      control={{ target: { kind: 'local' }, choice: undefined, accountSwitch }}
      accountSwitch={accountSwitch}
      variant="button"
      prominent={prominent}
      accounts={fixtureProviderAccounts}
      usage={fixtureAccountUsage(now)}
      autoContinueAt={autoContinueAt?.kind === 'scheduled' ? autoContinueAt.resetsAt : null}
    />
  )
}
