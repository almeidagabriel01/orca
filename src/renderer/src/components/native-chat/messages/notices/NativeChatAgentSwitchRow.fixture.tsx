import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { i18n, loadRendererUiLanguage } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { NativeChatNoticeRow } from './NativeChatNoticeRow'
import type {
  NativeChatMessage,
  NativeChatTextBlock
} from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatMessageList } from '../../NativeChatMessageList'
import type { NativeChatLiveSession } from '../../session/terminal/read/native-chat-live-session-contract'
import type { AgentSessionAgentSwitchMark } from '../../../../../../shared/agent-session/conversation-context/agent-session-agent-switch'

const agentMark: AgentSessionAgentSwitchMark = {
  kind: 'agent',
  fromAgent: 'claude',
  toAgent: 'codex',
  fromAccountLabel: 'work@example.com',
  toAccountLabel: 'personal@example.com',
  handoff: {
    excerpt:
      'Goal: make the sync retry after reconnect.\n\nDone so far:\n- Found the stalled loop in sync-worker.ts\n- Added a backoff test that fails today\n\nNext: wire the backoff into reconnect() and run the suite.',
    transcriptPath: '/home/user/.orca/agent-sessions/handoffs/3f2a9c/transcript.md'
  }
}

const accountMark: AgentSessionAgentSwitchMark = {
  kind: 'account',
  fromAgent: 'claude',
  toAgent: 'claude',
  fromAccountLabel: 'work@example.com',
  toAccountLabel: 'personal@example.com'
}

function divider(mark: AgentSessionAgentSwitchMark): NativeChatTextBlock {
  return {
    type: 'text',
    text: 'Continued on another agent',
    presentation: 'agent-switch',
    agentSwitch: mark
  }
}

function Surface({ mark }: { mark: AgentSessionAgentSwitchMark }): React.JSX.Element {
  return (
    <div className="native-chat-appearance bg-background p-4 text-chat-foreground">
      <NativeChatNoticeRow block={divider(mark)} />
    </div>
  )
}

export const agent = defineFixture({ width: 640, render: () => <Surface mark={agentMark} /> })

export const account = defineFixture({ width: 640, render: () => <Surface mark={accountMark} /> })

// Back to the system login, which has no saved row: the host names it by its email too.
const backToSystemMark: AgentSessionAgentSwitchMark = {
  kind: 'account',
  fromAgent: 'claude',
  toAgent: 'claude',
  fromAccountLabel: 'personal@example.com',
  toAccountLabel: 'system-login@example.com'
}

export const accountRoundTripPtBr = defineFixture({
  width: 640,
  render: () => (
    <>
      <Surface mark={accountMark} />
      <Surface mark={backToSystemMark} />
    </>
  ),
  setup: () => {
    useAppStore.setState((app) => ({
      settings: app.settings && { ...app.settings, uiLanguage: 'pt' }
    }))
  },
  interact: async () => {
    await i18n.changeLanguage(await loadRendererUiLanguage('pt'))
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
})

const AT = new Date().setHours(9, 0, 0, 0)

function said(id: string, role: NativeChatMessage['role'], body: string, minutes: number) {
  return {
    id,
    role,
    source: 'transcript' as const,
    timestamp: AT + minutes * 60_000,
    blocks: [{ type: 'text' as const, text: body }]
  }
}

const switchedChat: NativeChatLiveSession = {
  messages: [
    said('u1', 'user', 'Why does the sync stall after reconnect?', 0),
    said('a1', 'assistant', 'The retry loop in sync-worker.ts never resets its backoff.', 1),
    {
      id: 'switch',
      role: 'system',
      source: 'transcript',
      timestamp: AT + 2 * 60_000,
      blocks: [
        divider({
          kind: 'agent',
          fromAgent: 'antigravity',
          toAgent: 'claude',
          toAccountLabel: 'Work',
          handoff: { excerpt: 'raw transcript', transcriptPath: '/tmp/handoff.txt' }
        })
      ]
    },
    said('u2', 'user', 'Wire the backoff reset into reconnect().', 3),
    said('a2', 'assistant', 'Done: reconnect() now resets the backoff, and the test passes.', 4)
  ],
  agent: 'claude',
  sessionId: 'fixture-switch',
  status: 'ready',
  readPhase: 'ready',
  hasMore: false,
  loadingEarlier: false,
  olderHistoryGeneration: 0,
  loadEarlier: async () => 'exhausted'
}

export const chatAfterAgentSwitch = defineFixture({
  width: 720,
  render: () => (
    <div className="native-chat-appearance flex h-[420px] flex-col bg-background">
      <NativeChatMessageList session={switchedChat} isWorking={false} expandSignal={false} />
    </div>
  )
})
