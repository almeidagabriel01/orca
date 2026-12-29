// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentPickerEntry } from '#shared/agent-launch/picker/agent-launch-picker'
import { TooltipProvider } from '@/components/ui/tooltip'
import { NativeChatComposerModelMenu } from '../../../composer/controls/NativeChatComposerModelMenu'
import { useNativeChatHarnessSwitch } from './use-native-chat-harness-switch'
import {
  readNativeChatComposerDraft,
  updateNativeChatComposerDraft
} from '@/store/native-chat/drafts/native-chat-composer-draft-store'
import { clearDraftMemoryForTests } from '@/store/native-chat/drafts/native-chat-composer-draft-memory'
import {
  createMemoryNativeChatComposerDraftStorage,
  setNativeChatComposerDraftStorageForTests
} from '@/store/native-chat/drafts/native-chat-composer-draft-storage'
import {
  nativeChatComposerDraftWritesSettled,
  resetNativeChatComposerDraftPersistenceForTests
} from '@/store/native-chat/drafts/native-chat-composer-draft-persistence'
import { structuredAgentSessionDraftScopeKey } from '@/store/native-chat/drafts/native-chat-draft-scope'
import {
  hydrateNativeChatComposerDrafts,
  resetNativeChatComposerDraftLoadForTests
} from '@/store/native-chat/drafts/native-chat-composer-draft-load'

const { released, remoteCapability, callSession, hostStatusSelector, clientVersion } = vi.hoisted(
  () => ({
    released: vi.fn(() => true),
    remoteCapability: vi.fn<
      (target: unknown, capability: string) => 'supported' | 'unsupported' | 'unknown'
    >(() => 'unknown'),
    callSession: vi.fn<
      (target: unknown, method: string, params?: unknown) => Promise<{ ok: boolean }>
    >(() => Promise.resolve({ ok: true })),
    hostStatusSelector: vi.fn(() => null),
    clientVersion: vi.fn<() => Promise<string>>(() => Promise.resolve('1.4.295'))
  })
)

vi.mock(
  '../../../../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch-release',
  () => ({
    isAgentSessionProviderSwitchReleased: released
  })
)

vi.mock('@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability', () => ({
  useStructuredAgentSessionHostCapabilityState: remoteCapability
}))

vi.mock('@/runtime/native-chat/requests/structured-agent-session-call', () => ({
  callStructuredAgentSession: callSession
}))

vi.mock('../../../composer/controls/use-nine-router-reachable', () => ({
  useNineRouterReachable: () => true
}))

vi.mock('@/store/slices/runtime-status/views/use-runtime-status-view', () => ({
  useRuntimeHostStatusViewSelector: hostStatusSelector
}))

const args = {
  sessionId: 'session',
  target: { kind: 'local' as const },
  activeAgent: 'claude',
  fence: 1,
  transportEnabled: true
}
const scope = structuredAgentSessionDraftScopeKey(args.sessionId)
const CODEX = { agent: 'codex', options: { model: 'gpt-6.2-sol' } }
let disk: ReturnType<typeof createMemoryNativeChatComposerDraftStorage>

beforeEach(async () => {
  disk = createMemoryNativeChatComposerDraftStorage()
  setNativeChatComposerDraftStorageForTests(disk)
  resetNativeChatComposerDraftLoadForTests()
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: { updater: { getVersion: clientVersion } }
  })
  await hydrateNativeChatComposerDrafts()
})

afterEach(() => {
  cleanup()
  released.mockReturnValue(true)
  remoteCapability.mockReset()
  remoteCapability.mockReturnValue('unknown')
  callSession.mockReset()
  callSession.mockResolvedValue({ ok: true })
  hostStatusSelector.mockClear()
  clientVersion.mockReset()
  clientVersion.mockResolvedValue('1.4.295')
  clearDraftMemoryForTests()
  resetNativeChatComposerDraftPersistenceForTests()
  setNativeChatComposerDraftStorageForTests(null)
})

it('refuses a pick before saved drafts load, so the saved text survives', async () => {
  updateNativeChatComposerDraft(scope, { text: 'Review the migration' }, 'immediate')
  await nativeChatComposerDraftWritesSettled()
  const saved = new Map(disk.drafts)
  vi.resetModules()
  const storage = await import('@/store/native-chat/drafts/native-chat-composer-draft-storage')
  const restarted = storage.createMemoryNativeChatComposerDraftStorage()
  for (const [key, value] of saved) {
    restarted.drafts.set(key, value)
  }
  storage.setNativeChatComposerDraftStorageForTests(restarted)
  const testing = await import('@testing-library/react')
  const fresh = await import('./use-native-chat-harness-switch')
  const hook = testing.renderHook(() => fresh.useNativeChatHarnessSwitch(args))
  let accepted: boolean | undefined
  await testing.act(async () => {
    accepted = await hook.result.current?.switchTo('codex', CODEX.options)
  })
  expect(accepted).toBe(false)
  const load = await import('@/store/native-chat/drafts/native-chat-composer-draft-load')
  await load.hydrateNativeChatComposerDrafts()
  const store = await import('@/store/native-chat/drafts/native-chat-composer-draft-store')
  expect(store.readNativeChatComposerDraft(scope).text).toBe('Review the migration')
  hook.unmount()
})

it('ignores out-of-order earlier switchTo RPC failure so it does not clobber a newer pick', async () => {
  let resolveFirst: (value: { ok: boolean }) => void = () => {}
  callSession
    .mockImplementationOnce(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          resolveFirst = resolve
        })
    )
    .mockResolvedValueOnce({ ok: true })

  const hook = renderHook(() =>
    useNativeChatHarnessSwitch({ ...args, stagedTargetSelection: null })
  )
  let firstPromise: Promise<boolean> | undefined
  act(() => {
    firstPromise = hook.result.current?.switchTo('codex', CODEX.options, 'GPT-6.2 Sol')
  })
  await act(async () => {
    expect(await hook.result.current?.switchTo('antigravity')).toBe(true)
  })
  expect(hook.result.current?.selectedAgent).toBe('antigravity')

  // Earlier codex RPC now fails; antigravity must survive in both state and localStorage.
  await act(async () => {
    resolveFirst({ ok: false })
    expect(await firstPromise).toBe(false)
  })
  expect(hook.result.current?.selectedAgent).toBe('antigravity')
  expect(readNativeChatComposerDraft(scope).targetSelection?.agent).toBe('antigravity')
})

it('sends to the last accepted model after two overlapping picks are refused', async () => {
  const hook = renderHook(() => useNativeChatHarnessSwitch(args))
  await act(async () => {
    await hook.result.current?.switchTo('codex', CODEX.options)
  })

  const refused = { ok: false, refusal: { code: 'agent_session_operation_invalid' } }
  callSession.mockResolvedValue(refused)
  await act(async () => {
    await Promise.all([
      hook.result.current?.switchTo('antigravity'),
      hook.result.current?.switchTo('codex', { model: 'other' })
    ])
  })

  expect(hook.result.current?.targetSelection).toEqual(CODEX)
})

it('does not let an earlier in-flight request publishing Codex override a newer in-flight cancel to Claude', async () => {
  let resolveA: (value: { ok: boolean }) => void = () => {}
  let resolveB: (value: { ok: boolean }) => void = () => {}
  callSession
    .mockImplementationOnce(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          resolveA = resolve
        })
    )
    .mockImplementationOnce(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          resolveB = resolve
        })
    )
  let stagedTargetSelection: typeof CODEX | null = null
  const hook = renderHook(() => useNativeChatHarnessSwitch({ ...args, stagedTargetSelection }))

  let promiseA: Promise<boolean> | undefined
  let promiseB: Promise<boolean> | undefined
  act(() => {
    promiseA = hook.result.current?.switchTo('codex', CODEX.options, 'GPT-6.2 Sol')
  })
  act(() => {
    promiseB = hook.result.current?.switchTo('claude')
  })
  expect(hook.result.current?.selectedAgent).toBe('claude')

  // Request A commits on host and publishes stagedTargetSelection = Codex while cancel B is still in flight.
  stagedTargetSelection = { agent: 'codex', options: { model: 'gpt-6.2-sol' } }
  hook.rerender()
  expect(hook.result.current?.selectedAgent).toBe('claude')
  expect(hook.result.current?.pendingSwitch).toBeNull()

  await act(async () => {
    resolveA({ ok: true })
    resolveB({ ok: true })
    await promiseA
    expect(await promiseB).toBe(true)
  })
  expect(hook.result.current?.selectedAgent).toBe('claude')
})

it('does not send a retained pick to another host with the same session id', async () => {
  remoteCapability.mockReturnValue('supported')
  const other = { kind: 'environment' as const, environmentId: 'other' }
  const hook = renderHook(
    (remote: boolean) =>
      useNativeChatHarnessSwitch({ ...args, target: remote ? other : args.target }),
    { initialProps: false }
  )
  await act(async () => {
    await hook.result.current?.switchTo('codex', CODEX.options)
  })
  expect(hook.result.current?.targetSelection).toEqual(CODEX)

  hook.rerender(true)
  expect(hook.result.current?.targetSelection).toEqual({ agent: 'claude' })
  hook.rerender(false)
  expect(hook.result.current?.targetSelection).toEqual(CODEX)
})

it('keeps the account picked for an agent across its models and drops it with the agent', async () => {
  const hook = renderHook(() =>
    useNativeChatHarnessSwitch({ ...args, stagedTargetSelection: null })
  )
  await act(async () => {
    await hook.result.current?.switchTo('codex', CODEX.options)
  })
  await act(async () => {
    await hook.result.current?.chooseAccount?.('codex', 'side')
  })
  expect(hook.result.current?.targetSelection).toEqual({ ...CODEX, accountChoice: 'side' })
  await act(async () => {
    await hook.result.current?.switchTo('codex', { model: 'gpt-6.1-sol' })
  })
  expect(callSession.mock.calls.at(-1)?.[2]).toMatchObject({
    targetSelection: {
      agent: 'codex',
      options: { model: 'gpt-6.1-sol' },
      accountChoice: 'side'
    }
  })
  await act(async () => {
    await hook.result.current?.switchTo('antigravity')
  })
  expect(hook.result.current?.targetSelection).toEqual({ agent: 'antigravity' })
  await act(async () => {
    await hook.result.current?.chooseAccount?.('codex', 'side')
  })
  expect(hook.result.current?.targetSelection).toEqual({ agent: 'codex', accountChoice: 'side' })
})

it('offers no account for the picked agent on a host that would ignore it', async () => {
  remoteCapability.mockImplementation((_target, capability) =>
    capability === 'agent-session.target-account.v1' ? 'unsupported' : 'supported'
  )
  const hook = renderHook(() =>
    useNativeChatHarnessSwitch({
      ...args,
      target: { kind: 'environment', environmentId: 'remote' },
      stagedTargetSelection: { agent: 'codex', accountChoice: 'side' }
    })
  )
  expect(hook.result.current?.targetSelection).toEqual({ agent: 'codex' })
  expect(hook.result.current?.chooseAccount).toBeUndefined()
  expect(hook.result.current?.accountLock?.('codex')).toBe('serverOld')
})

function pickerEntry(agent: 'claude' | 'codex', id: string, label: string): AgentPickerEntry {
  return {
    agent,
    label: agent,
    rows: [],
    surfaces: ['chat'],
    defaultSurface: 'chat',
    terminal: {},
    structured: { model: id },
    catalog: {
      origin: 'probe',
      fetchedAt: 1,
      models: [{ id, label, isDefault: true, efforts: [] }]
    },
    catalogRead: 'settled'
  }
}

function NineRouterModelMenu(): React.JSX.Element {
  const harnessSwitch = useNativeChatHarnessSwitch({ ...args, stagedTargetSelection: null })
  return (
    <TooltipProvider>
      <NativeChatComposerModelMenu
        agent="claude"
        chatAccount={{ target: args.target, choice: '9router' }}
        isWorking={false}
        surface={{
          setOption: async () => ({ snapshot: [] }),
          invokeAction: async () => ({ snapshot: [] }),
          getSnapshot: () => [],
          subscribe: () => () => {}
        }}
        snapshot={[
          {
            id: 'model',
            label: 'Model',
            category: 'model',
            settable: true,
            transport: 'agent-session',
            valueSource: 'default',
            kind: {
              type: 'select',
              currentValue: 'opus',
              choices: [{ value: 'opus', label: 'Opus' }]
            }
          }
        ]}
        harnessSwitch={
          harnessSwitch && {
            ...harnessSwitch,
            entries: [
              pickerEntry('claude', 'opus', 'Opus'),
              pickerEntry('codex', 'gpt-6.2-sol', 'GPT-6.2 Sol')
            ]
          }
        }
      />
    </TooltipProvider>
  )
}

it('leaves 9router for another agent and model from the model menu', async () => {
  render(<NineRouterModelMenu />)
  await act(async () => fireEvent.click(screen.getByRole('button', { name: /Default/ })))
  await act(async () =>
    fireEvent.click(screen.getByRole('button', { name: /codex/i, expanded: false }))
  )
  await act(async () => fireEvent.click(screen.getByRole('radio', { name: /GPT-6.2 Sol/ })))
  expect(readNativeChatComposerDraft(scope).targetSelection).toMatchObject(CODEX)
})
