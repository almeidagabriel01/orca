import { beforeEach, describe, expect, it, vi } from 'vitest'

const launch = vi.hoisted(() => vi.fn())
const closeUnifiedTab = vi.hoisted(() => vi.fn())
const draft = vi.hoisted(() => ({ text: '', attachments: false }))
const toastError = vi.hoisted(() => vi.fn())

vi.mock('sonner', () => ({ toast: { error: toastError } }))
vi.mock('@/i18n/i18n', () => ({ translate: (_key: string, fallback: string) => fallback }))
vi.mock('@/store/index', () => ({
  useAppStore: {
    getState: () => ({
      unifiedTabsByWorktree: { wt1: [{ id: 'tab1', groupId: 'g1' }] },
      closeUnifiedTab
    })
  }
}))
vi.mock('@/lib/agent-session/tab-identity/structured-chat-tab-index', () => ({
  structuredChatTabBySessionId: (
    tabs: Record<string, { id: string; groupId: string }[]>,
    worktreeId: string
  ) => tabs[worktreeId]?.[0]
}))
vi.mock('@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab', () => ({
  launchAgentInNewTabWithOutcome: launch
}))
vi.mock('@/components/native-chat/composer/focus/native-chat-composer-focus-intent', () => ({
  captureNativeChatComposerFocusIntent: () => undefined
}))
vi.mock('@/components/native-chat/drafts/native-chat-composer-draft-store', () => ({
  readNativeChatComposerDraft: () => ({ text: draft.text })
}))
vi.mock('@/components/native-chat/attachments/chips/native-chat-pending-attachment-cache', () => ({
  nativeChatComposerHasUserContent: () => draft.text.trim() !== '' || draft.attachments
}))

import { replaceUnstartedChatAgent } from './replace-unstarted-chat-agent'

describe('replaceUnstartedChatAgent', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    draft.text = ''
    draft.attachments = false
    launch.mockReturnValue({ surface: { kind: 'local-chat', tabId: 'new' } })
  })

  it('opens a chat on the picked agent in the same group and closes the empty one', () => {
    expect(replaceUnstartedChatAgent({ sessionId: 's1', agent: 'codex' })).toBe(true)
    expect(launch).toHaveBeenCalledWith(
      expect.objectContaining({
        agent: 'codex',
        worktreeId: 'wt1',
        groupId: 'g1',
        requestedSurface: 'chat'
      })
    )
    expect(closeUnifiedTab).toHaveBeenCalledWith('tab1', { recordInteraction: false })
  })

  it('pins Claude accounts and carries the typed text as a draft', () => {
    draft.text = 'hello'
    replaceUnstartedChatAgent({ sessionId: 's1', agent: 'claude', accountChoice: 'acc-1' })
    const args = launch.mock.calls[0][0]
    expect(Object.values(args.chatSessionOptions)).toEqual(['acc-1'])
    expect(args).toMatchObject({ prompt: 'hello', promptDelivery: 'draft' })
  })

  it('does not pin an account for other agents', () => {
    replaceUnstartedChatAgent({ sessionId: 's1', agent: 'codex', accountChoice: 'acc-1' })
    expect(launch.mock.calls[0][0].chatSessionOptions).toBeUndefined()
  })

  it('keeps the chat when the launch is refused or attachments would be lost', () => {
    launch.mockReturnValue({ refused: true })
    expect(replaceUnstartedChatAgent({ sessionId: 's1', agent: 'codex' })).toBe(false)
    draft.attachments = true
    expect(replaceUnstartedChatAgent({ sessionId: 's1', agent: 'codex' })).toBe(false)
    expect(closeUnifiedTab).not.toHaveBeenCalled()
    expect(toastError).toHaveBeenCalled()
  })
})
