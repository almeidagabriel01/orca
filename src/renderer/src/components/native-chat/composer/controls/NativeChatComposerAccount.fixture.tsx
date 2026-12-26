import { defineFixture } from '../../../../component-fixtures/component-fixture'
import {
  fixtureCodexAccounts,
  fixtureCodexUsage
} from '../../../../component-fixtures/fixture-provider-accounts'
import type { AgentPickerEntry } from '../../../../../../shared/agent-launch/picker/agent-launch-picker'
import type {
  SessionOptionDescriptor,
  SessionOptionsSurface
} from '../../../../../../shared/native-chat/input/native-chat-session-options'
import type { NativeChatAccountLock } from '../../session/options/structured/native-chat-account-lock'
import type { NativeChatHarnessSwitchControl } from '../../session/options/structured/use-native-chat-harness-switch'
import { NativeChatComposerActions } from './NativeChatComposerActions'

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
}

const EFFORTS = ['low', 'medium', 'high'].map((value) => ({
  value,
  label: value.charAt(0).toUpperCase() + value.slice(1)
}))
const MODELS = {
  claude: [
    { id: 'claude-opus-4-6', label: 'Opus 4.6' },
    { id: 'claude-sonnet-4-6', label: 'Sonnet 4.6' },
    { id: 'claude-haiku-4-5', label: 'Haiku 4.5' }
  ],
  codex: [
    { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra' },
    { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol' }
  ],
  antigravity: [{ id: 'gemini-4-neon', label: 'Gemini 4 Neon' }]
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

const snapshotOf = (agent: 'claude' | 'codex'): SessionOptionDescriptor[] => {
  const shared = {
    transport: 'agent-session' as const,
    settable: true,
    valueSource: 'applied' as const
  }
  return [
    {
      ...shared,
      id: 'model',
      label: 'Model',
      category: 'model',
      kind: {
        type: 'select',
        currentValue: MODELS[agent][0].id,
        choices: MODELS[agent].map((model) => ({ value: model.id, label: model.label }))
      }
    },
    {
      ...shared,
      id: 'effort',
      label: 'Effort',
      category: 'thought_level',
      kind: { type: 'select', currentValue: 'medium', choices: EFFORTS }
    }
  ]
}

function Composer({
  agent = 'claude',
  choice,
  otherLock,
  lock,
  busy = false
}: ComposerState): React.JSX.Element {
  const snapshot = snapshotOf(agent)
  const surface: SessionOptionsSurface = {
    getSnapshot: () => snapshot,
    subscribe: () => () => {},
    setOption: async () => ({ snapshot }),
    invokeAction: async () => ({ snapshot })
  }
  const target = { kind: 'local' as const }
  const harnessSwitch: NativeChatHarnessSwitchControl = {
    activeAgent: agent,
    selectedAgent: agent,
    switching: false,
    target,
    entries: ENTRIES,
    switchTo: async () => true,
    pendingSwitch: null,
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
          harnessSwitch={harnessSwitch}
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
    width = 560,
    tab,
    after,
    lists = 'ready'
  }: {
    width?: number
    /** The agent opened in the menu; absent keeps the menu closed. */
    tab?: string
    after?: () => Promise<void>
    lists?: 'ready' | 'loading' | 'failed'
  } = {}
) {
  const list = <T,>(value: T) =>
    lists === 'ready'
      ? async () => value
      : () =>
          lists === 'failed' ? Promise.reject(new Error('fixture')) : wait(3000).then(() => value)
  return defineFixture({
    width,
    store: { rateLimits: fixtureCodexUsage(Date.now()) },
    setup: () => {
      const { claude, codex } = fixtureCodexAccounts
      const one = {
        ...codex,
        accounts: codex.accounts.slice(0, 1),
        systemDefault: codex.systemDefault && { ...codex.systemDefault, hasAuth: false }
      }
      window.api.claudeAccounts.list = list(claude)
      window.api.codexAccounts.list = list(state.single ? one : codex)
      const call = window.api.runtime.call
      window.api.runtime.call = async (request) =>
        request.method === 'accounts.antigravityList'
          ? {
              id: 'fixture',
              ok: true,
              result: {
                accounts: [antigravityAccount('home', 'Home'), antigravityAccount('job', 'Job')],
                activeAccountId: 'home',
                selectedAccountId: 'home',
                currentAccount: null
              },
              _meta: { runtimeId: 'fixture' }
            }
          : call(request)
    },
    render: () => <Composer {...state} />,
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
      const tabs = () => [...document.querySelectorAll<HTMLElement>('[role="tab"]')]
      ;(await found(() => tabs().find((item) => item.ariaLabel?.includes(tab))))?.click()
      await wait(800)
      await after?.()
    }
  })
}

const pickAccount = async (name: string): Promise<void> => {
  const rows = document.querySelectorAll<HTMLElement>('[data-native-chat-accounts] button')
  ;[...rows].find((row) => row.textContent?.includes(name))?.click()
  await wait(500)
}

export const closed = composer({ choice: 'personal' })
export const closedNarrow = composer({ choice: 'personal' }, { width: 340 })
export const claudeOpen = composer({ choice: 'personal' }, { tab: 'Claude' })
export const codexOpen = composer({ choice: 'personal' }, { tab: 'Codex' })
export const antigravityOpen = composer({ choice: 'personal' }, { tab: 'Antigravity' })
export const newCodexChat = composer({ agent: 'codex' }, { tab: 'Codex' })
export const oldServerOtherAgent = composer(
  { choice: 'personal', otherLock: 'serverOld' },
  { tab: 'Codex' }
)
export const oldServerNewCodexChat = composer(
  { agent: 'codex', lock: 'serverOld' },
  { tab: 'Codex' }
)
export const openNarrow = composer({ choice: 'personal' }, { width: 340, tab: 'Claude' })
export const oneAccount = composer({ agent: 'codex', single: true }, { tab: 'Codex' })
export const listLoading = composer({}, { tab: 'Claude', lists: 'loading' })
export const listFailed = composer({}, { tab: 'Claude', lists: 'failed' })
export const nineRouter = composer({ choice: '9router' }, { tab: 'Claude' })
/** Picking an account mid-turn asks before it stops the turn; the menu is gone by then. */
export const stopAndSwitch = composer(
  { choice: 'personal', busy: true },
  { tab: 'Claude', after: () => pickAccount('side') }
)
