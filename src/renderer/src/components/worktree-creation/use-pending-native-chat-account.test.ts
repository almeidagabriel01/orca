// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { PendingWorktreeCreation } from '@/lib/workspace/creation/pending-worktree-creation'
import { projectPendingStructuredWorktreeRequest } from '@/lib/workspace/creation/pending-worktree-structured-request'
import { useAppStore } from '@/store'

const { capabilityOf } = vi.hoisted(() => ({
  capabilityOf: vi.fn((_capability: string): string => 'supported')
}))
vi.mock(
  '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability',
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useStructuredAgentSessionHostCapabilityState: (_target: unknown, capability: string) =>
      capabilityOf(capability)
  })
)
vi.mock('@/runtime/native-chat/requests/structured-agent-session-call', () => ({
  callStructuredAgentSession: () => new Promise(() => {})
}))

import { usePendingNativeChatOptions } from './use-pending-native-chat-options'

const ID = 'creation'
const entry: PendingWorktreeCreation = {
  creationId: ID,
  phase: 'creating',
  status: 'creating',
  startedAt: 0,
  indeterminate: false,
  loaderVisible: true,
  request: {
    repoId: 'repo',
    name: 'fixes',
    setupDecision: 'inherit',
    agent: 'codex',
    agentLaunchRoute: 'structured-native-chat',
    pendingFirstAgentMessageRename: false,
    note: '',
    startupPlan: null,
    quickPrompt: '',
    quickTelemetry: null
  }
}

function pendingChat() {
  useAppStore.setState({ pendingWorktreeCreations: { [ID]: entry } })
  return renderHook(() =>
    usePendingNativeChatOptions(
      useAppStore((state) => state.pendingWorktreeCreations[ID]),
      'local',
      undefined
    )
  ).result
}
const launched = () =>
  projectPendingStructuredWorktreeRequest(
    useAppStore.getState().pendingWorktreeCreations[ID],
    entry.request
  )

afterEach(() => {
  useAppStore.setState({ pendingWorktreeCreations: {} })
  capabilityOf.mockImplementation(() => 'supported')
})

it('starts a new Codex chat on the account picked while its worktree is created', async () => {
  const chat = pendingChat()
  await act(async () => {
    await chat.current.chatAccount?.accountSwitch?.switchTo({
      agent: 'codex',
      accountChoice: 'side'
    })
  })
  expect(chat.current.chatAccount?.choice).toBe('side')
  expect(launched().launchInputs?.chatSessionOptions).toEqual({ agentAccount: 'side' })
})

it('starts another agent on the account picked for it', async () => {
  const chat = pendingChat()
  await act(async () => {
    await chat.current.harnessSwitch?.chooseAccount?.('claude', 'work')
  })
  expect(launched()).toMatchObject({
    agent: 'claude',
    launchInputs: { chatSessionOptions: { agentAccount: 'work' } }
  })
})

it('keeps the account but locks it on a server that would refuse the create', () => {
  capabilityOf.mockImplementation((capability) =>
    capability === 'agentSession.codex-chat-account.v1' ? 'unsupported' : 'supported'
  )
  const chat = pendingChat()
  expect(chat.current.chatAccount?.lock).toBe('serverOld')
  expect(chat.current.harnessSwitch?.accountLock?.('claude')).toBeUndefined()
})
