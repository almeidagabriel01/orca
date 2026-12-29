import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { switcherAccounts, switcherUsage } from './native-chat-composer-account-fixture-data'
import type { AgentPickerEntry } from '#shared/agent-launch/picker/agent-launch-picker'
import type {
  SessionOptionDescriptor,
  SessionOptionsSurface
} from '#shared/native-chat/input/native-chat-session-options'
import type { NativeChatAccountLock } from '../../session/options/structured/native-chat-account-lock'
import type { NativeChatHarnessSwitchControl } from '../../session/options/structured/use-native-chat-harness-switch'
import { NativeChatComposerActions } from './NativeChatComposerActions'
import { NineRouterControlContext } from '../../session/options/controls/switcher-menu/nine-router-control-context'
import { nineRouterStatusFixture } from '../../../status-bar/usage/nine-router-status-fixture-data'
import type { NineRouterStatus } from '#shared/nine-router/nine-router-contract'

// The composer's one button for agent, account and model, with its menu.
type ComposerState = {
  agent?: 'claude' | 'codex'
  choice?: string
  /** Why another agent's account can't be chosen. */
  otherLock?: NativeChatAccountLock
  /** Why the chat's own account can't be chosen. */
  lock?: NativeChatAccountLock
  busy?: boolean
  single?: boolean
  /** The chat can't change agent. */
  fixedAgent?: boolean
  /** Another agent is picked for the next message. */
  staged?: boolean
  efforts?: string[]
  tiers?: string[]
  many?: boolean
  /** The model list is still being read. */
  modelsLoading?: boolean
  /** What the 9router reports; absent is a server with nothing to report. */
  router?: Partial<NineRouterStatus>
}

const levels = (values: string[]) =>
  values.map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1) }))
const EFFORTS = levels(['low', 'medium', 'high', 'xhigh', 'max'])
const named = (...labels: string[]) =>
  labels.map((label) => ({ id: label.toLowerCase().replaceAll(' ', '-'), label }))
const MODELS = {
  claude: named('Opus 5.6', 'Sonnet 5.6', 'Haiku 5.5', 'Fable 5.2', 'Opus 4.6', 'Sonnet 4.6'),
  codex: named(
    'GPT-6.3 Astra',
    'GPT-6.2 Sol',
    'GPT-6.1 Terra',
    'GPT-6.1 Sol',
    'GPT-6 Luna',
    'GPT-6 Terra'
  ),
  antigravity: named('Gemini 4 Neon', 'Gemini 4 Flash'),
  opencode: named('Nimbus 2', 'Nimbus 2 Mini'),
  devin: named('Harbor 3'),
  grok: named('Quartz 5')
}

const entry = (agent: keyof typeof MODELS, label: string): AgentPickerEntry => ({
  agent,
  label,
  rows: [],
  surfaces: ['chat'],
  defaultSurface: 'chat',
  terminal: {},
  structured: { model: MODELS[agent][0].id },
  catalog: {
    origin: 'probe',
    fetchedAt: 1,
    models: MODELS[agent].map((model, index) => ({
      ...model,
      isDefault: index === 0,
      efforts: EFFORTS
    }))
  },
  catalogRead: 'settled'
})
const ENTRIES = [
  entry('claude', 'Claude'),
  entry('codex', 'Codex'),
  entry('antigravity', 'Antigravity')
]
const modelsOf = (agent: string) => Object.entries(MODELS).find(([id]) => id === agent)?.[1] ?? []
const MANY_ENTRIES = [
  ...ENTRIES,
  entry('opencode', 'OpenCode'),
  entry('devin', 'Devin'),
  entry('grok', 'Grok')
]

const snapshotOf = ({
  agent = 'claude',
  choice,
  efforts,
  tiers
}: ComposerState): SessionOptionDescriptor[] => {
  const shown = efforts ? levels(efforts) : EFFORTS
  const shared = {
    transport: 'agent-session' as const,
    settable: true,
    valueSource: 'applied' as const
  }
  return [
    {
      ...shared,
      ...(choice === '9router' ? { valueSource: 'default' as const } : {}),
      id: 'model',
      label: 'Model',
      category: 'model',
      kind: {
        type: 'select',
        currentValue: MODELS[agent][0].id,
        choices: MODELS[agent].map((model) => ({ value: model.id, label: model.label }))
      }
    },
    ...(shown.length
      ? [
          {
            ...shared,
            id: 'effort',
            label: 'Effort',
            category: 'thought_level' as const,
            kind: { type: 'select' as const, currentValue: 'high', choices: shown }
          }
        ]
      : []),
    ...(tiers
      ? [
          {
            ...shared,
            id: 'serviceTier',
            label: 'Speed',
            category: 'model_config' as const,
            kind: {
              type: 'select' as const,
              currentValue: 'default',
              choices: levels(['default', ...tiers])
            }
          }
        ]
      : [])
  ]
}

function Composer(state: ComposerState): React.JSX.Element {
  const { agent = 'claude', choice, otherLock, lock, busy = false, staged, many } = state
  const snapshot = snapshotOf(state)
  const entries = (many ? MANY_ENTRIES : ENTRIES).map((item) => {
    const extra = Array.from({ length: many ? 14 : 0 }, (_, index) => `Preview ${index + 1}`)
    return state.modelsLoading
      ? {
          ...item,
          structured: {},
          catalog: { origin: 'unknown' as const },
          catalogRead: 'pending' as const
        }
      : {
          ...item,
          catalog: {
            origin: 'probe' as const,
            fetchedAt: 1,
            models: [...modelsOf(item.agent), ...named(...extra)].map((model, index) => ({
              ...model,
              isDefault: index === 0,
              efforts: state.efforts ? levels(state.efforts) : EFFORTS,
              ...(state.tiers
                ? {
                    serviceTiers: levels(state.tiers)
                  }
                : {})
            }))
          }
        }
  })
  const surface: SessionOptionsSurface = {
    getSnapshot: () => snapshot,
    subscribe: () => () => {},
    setOption: async () => ({ snapshot }),
    invokeAction: async () => ({ snapshot })
  }
  const target = { kind: 'local' as const }
  const harnessSwitch: NativeChatHarnessSwitchControl = {
    activeAgent: agent,
    selectedAgent: staged ? 'codex' : agent,
    switching: false,
    target,
    entries,
    switchTo: async () => true,
    pendingSwitch: staged ? { agent: 'codex' } : null,
    ...(staged ? { pickedTargetSelection: { agent: 'codex', accountChoice: 'side' } } : {}),
    ...(otherLock ? {} : { chooseAccount: async () => true }),
    accountLock: () => otherLock
  }
  return (
    <div className="native-chat-appearance flex h-[36rem] flex-col justify-end bg-chat-pane p-3">
      <div
        data-composer-field
        className="rounded-xl border border-chat-composer-border bg-chat-composer-surface p-1.5"
      >
        <NativeChatComposerActions
          attachDisabled={false}
          dictationDisabled
          sendDisabled={false}
          hasDraft
          isWorking={busy}
          isDictating={false}
          isDictationHoldMode={false}
          onAttach={() => {}}
          onDictationToggle={() => {}}
          onDictationHoldStart={() => {}}
          onDictationHoldEnd={() => {}}
          onSend={() => {}}
          sessionOptionsSurface={surface}
          sessionOptionsSnapshot={snapshot}
          harnessSwitch={state.fixedAgent ? null : harnessSwitch}
          agent={agent}
          chatAccount={{
            target,
            choice,
            ...(lock ? { lock } : {}),
            accountSwitch: { agent, busy, switchTo: async () => 'switched' }
          }}
        />
      </div>
    </div>
  )
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const found = async (
  read: () => HTMLElement | null | undefined
): Promise<HTMLElement | null | undefined> => {
  for (let tries = 0; tries < 80 && !read(); tries += 1) {
    await wait(50)
  }
  return read()
}
const antigravityAccount = (id: string, displayName: string) => ({
  id,
  displayName,
  email: `${id}@example.com`,
  subject: id,
  authMethod: 'google',
  createdAt: 0,
  updatedAt: 0
})

function composer(
  state: ComposerState,
  {
    width = 700,
    tab,
    available,
    after,
    lists = 'ready'
  }: {
    width?: number
    /** The agent opened in the menu; absent keeps the menu closed. */
    tab?: string
    /** The window's room for the menu, in px. */
    available?: { width?: number; height?: number }
    after?: () => Promise<void>
    lists?: 'ready' | 'loading' | 'failed'
  } = {}
) {
  const list = <T,>(value: T) =>
    lists === 'ready'
      ? async () => value
      : () =>
          lists === 'failed' ? Promise.reject(new Error('fixture')) : wait(9000).then(() => value)
  return defineFixture({
    width,
    store: { rateLimits: switcherUsage(Date.now()) },
    setup: () => {
      const { claude, codex } = switcherAccounts(state)
      window.api.claudeAccounts.list = list(claude)
      window.api.codexAccounts.list = list(codex)
      const call = window.api.runtime.call
      window.api.runtime.call = async (request) =>
        request.method === 'accounts.antigravityList'
          ? {
              id: 'fixture',
              ok: true,
              result: {
                accounts: [antigravityAccount('home', 'Home'), antigravityAccount('job', 'Work')],
                activeAccountId: 'home',
                selectedAccountId: 'home',
                currentAccount: null
              },
              _meta: { runtimeId: 'fixture' }
            }
          : call(request)
      const style =
        document.querySelector('style[data-menu-room]') ?? document.createElement('style')
      style.setAttribute('data-menu-room', '')
      style.textContent = Object.entries(available ?? {})
        .map(
          ([side, px]) =>
            `[data-slot="popover-content"]{--radix-popover-content-available-${side}:${px}px!important}`
        )
        .join('')
      document.head.append(style)
    },
    render: () => (
      <NineRouterControlContext
        value={
          state.router
            ? {
                status: { ...nineRouterStatusFixture(Date.now()), ...state.router },
                setStrategy: () => {},
                setAccountActive: () => {}
              }
            : null
        }
      >
        <Composer {...state} />
      </NineRouterControlContext>
    ),
    interact: async (frame) => {
      await wait(400)
      if (!tab) {
        return
      }
      ;(await found(() => frame.querySelector('[data-composer-control="model"] button')))?.click()
      if (lists !== 'loading') {
        // A list the loading fixture still holds back is shared with this one.
        await found(() => (frame.querySelector('.animate-spin') ? null : frame))
      }
      const agents = () => [
        ...document.querySelectorAll<HTMLElement>('[data-switcher-panel="agents"] button')
      ]
      ;(
        await found(() =>
          agents().find((item) => item.checkVisibility() && item.textContent?.startsWith(tab))
        )
      )?.click()
      await wait(800)
      await after?.()
    }
  })
}

const press = async (...keys: string[]): Promise<void> => {
  for (const key of keys) {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    )
    await wait(60)
  }
}
const search = async (text: string): Promise<void> => {
  const input = document.querySelector<HTMLInputElement>('[cmdk-input]')!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await wait(500)
}
const pickAccount = async (name: string): Promise<void> => {
  const rows = document.querySelectorAll<HTMLElement>('[data-native-chat-accounts] [role="radio"]')
  ;[...rows].find((row) => row.textContent?.includes(name))?.click()
  await wait(500)
}

export const closed = composer({ choice: 'personal' })
export const closedNarrow = composer({ choice: 'personal' }, { width: 340 })
export const closedCodex = composer({ agent: 'codex' })
export const claudeOpen = composer({ choice: 'personal' }, { tab: 'Claude' })
export const browsingCodex = composer({ choice: 'personal' }, { tab: 'Codex' })
export const codexChat = composer({ agent: 'codex', tiers: ['fast'] }, { tab: 'Codex' })
export const codexTiers = composer(
  {
    agent: 'codex',
    tiers: ['fast', 'flex'],
    efforts: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent']
  },
  { tab: 'Codex' }
)
export const noEffort = composer({ choice: 'personal', efforts: [] }, { tab: 'Claude' })
export const antigravityOpen = composer({ choice: 'personal' }, { tab: 'Antigravity' })
export const oldServerOtherAgent = composer(
  { choice: 'personal', otherLock: 'serverOld' },
  { tab: 'Codex' }
)
export const oldServerCodexChat = composer({ agent: 'codex', lock: 'serverOld' }, { tab: 'Codex' })
export const openNarrow = composer(
  { choice: 'personal' },
  { width: 340, tab: 'Claude', available: { width: 340 } }
)
export const lowWindow = composer(
  { choice: 'personal' },
  { tab: 'Claude', available: { height: 260 } }
)
export const many = composer({ choice: 'personal', many: true }, { tab: 'Claude' })
export const oneAccount = composer({ agent: 'codex', single: true }, { tab: 'Codex' })
export const fixedAgent = composer({ choice: 'personal', fixedAgent: true }, { tab: 'Claude' })
export const staged = composer({ choice: 'personal', staged: true }, { tab: 'Codex' })
export const listLoading = composer({ modelsLoading: true }, { tab: 'Codex', lists: 'loading' })
export const listFailed = composer({}, { tab: 'Claude', lists: 'failed' })
export const nineRouter = composer({ choice: '9router' }, { tab: 'Claude' })
export const nineRouterElsewhere = composer({ choice: '9router' }, { tab: 'Codex' })
export const nineRouterAutomatic = composer({ choice: '9router', router: {} }, { tab: 'Claude' })
export const nineRouterDrain = composer(
  { choice: '9router', router: { strategy: 'drain' } },
  { tab: 'Claude' }
)
export const nineRouterAutomaticClosed = composer({ choice: '9router', router: {} })
export const nineRouterAutomaticNarrow = composer(
  { choice: '9router', router: {} },
  { width: 340, tab: 'Claude', available: { width: 340 } }
)
/** Arrows go from the search through the strategy to the second account's switch. */
export const nineRouterKeyboard = composer(
  { choice: '9router', router: {} },
  { tab: 'Claude', after: () => press('ArrowRight', 'ArrowDown', 'ArrowDown') }
)
export const nineRouterFixedAgent = composer(
  { choice: '9router', router: {}, fixedAgent: true },
  { tab: 'Claude' }
)
export const nineRouterModelByHand = composer(
  { choice: '9router', router: { autoModel: false } },
  { tab: 'Claude' }
)
export const busy = composer({ choice: 'personal', busy: true }, { tab: 'Claude' })
export const searching = composer(
  { choice: 'personal' },
  { tab: 'Claude', after: () => search('son') }
)
export const searchingNothing = composer(
  { choice: 'personal' },
  { tab: 'Claude', after: () => search('zzz') }
)
/** From the search into the accounts, down to one that isn't in use. */
export const keyboard = composer(
  { choice: 'personal' },
  { tab: 'Claude', after: () => press('ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown') }
)
/** Picking an account mid-turn asks before it stops the turn; the menu is gone by then. */
export const stopAndSwitch = composer(
  { choice: 'personal', busy: true },
  { tab: 'Claude', after: () => pickAccount('Marina') }
)
