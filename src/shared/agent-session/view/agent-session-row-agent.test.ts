import { describe, expect, it } from 'vitest'
import type { AgentJournalRenderItem } from '../journal/agent-session-journal-types'
import { withNativeChatCutTurnNotices } from '../../native-chat/transcript/turns/native-chat-cut-turn-notice'
import { agentOfRow } from './agent-session-row-agent'
import { projectStructuredAgentSessionMessages } from './structured-agent-session-message-projection'

function row(sequence: number, body: AgentJournalRenderItem['body']): AgentJournalRenderItem {
  return { itemId: `orca:row-${sequence}`, revision: 1, body, sequence, observedAt: sequence }
}

const switched = (sequence: number, fromAgent: 'claude' | 'codex', toAgent: 'claude' | 'codex') =>
  row(sequence, {
    kind: 'status',
    text: 'Switched',
    presentation: 'harness-switched',
    harnessSwitch: { fromAgent, toAgent }
  })

const warning = (sequence: number) =>
  row(sequence, { kind: 'status', text: 'Unknown key', tone: 'warning' })

const sent = (sequence: number) =>
  row(sequence, { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'hello' }] })

const cutTurn = (sequence: number) =>
  row(sequence, {
    kind: 'status',
    text: '',
    turnLifecycle: {
      turnId: `turn-${sequence}`,
      state: 'interrupted',
      startedAt: 1,
      completedAt: 2
    }
  } as AgentJournalRenderItem['body'])

/** Claude, then Codex, then back on Claude, which is the chat's agent now. */
const items = [
  warning(1),
  switched(2, 'claude', 'codex'),
  sent(3),
  warning(4),
  cutTurn(5),
  switched(6, 'codex', 'claude'),
  warning(7)
]

describe('rows of a chat that switched agents', () => {
  it('keeps each notice under the agent that wrote it after the chat switches back', () => {
    const rows = withNativeChatCutTurnNotices(items, { agentName: 'Claude' })
    const agents = projectStructuredAgentSessionMessages(rows, [], []).flatMap((message) =>
      message.blocks.flatMap((block) =>
        block.type === 'text' && block.text === 'Unknown key' ? [block.chatAgent] : []
      )
    )
    expect(agents).toEqual(['claude', 'codex', 'claude'])
    expect(agentOfRow(rows.find(({ itemId }) => itemId === 'orca:row-3')!)).toBe('codex')
  })

  it('blames an unexplained stop on the agent whose turn was cut', () => {
    const texts = withNativeChatCutTurnNotices(items, { agentName: 'Claude' }).flatMap(({ body }) =>
      body.kind === 'status' && body.tone === 'error' ? [body.text] : []
    )
    expect(texts).toHaveLength(1)
    expect(texts[0]).toContain('Codex')
  })

  it('reads the agent of an older page without its switch from its provider rows', () => {
    const page = [warning(1), { ...sent(2), itemId: 'codex:thread:turn:0' }]
    const rows = withNativeChatCutTurnNotices(page, { agentName: 'Claude' })
    expect(rows.map(agentOfRow)).toEqual(['codex', 'codex'])
  })

  it('leaves a chat that never switched untouched', () => {
    const rows = [warning(1), { ...sent(2), itemId: 'claude:session:uuid' }]
    expect(withNativeChatCutTurnNotices(rows, { agentName: 'Claude' })).toBe(rows)
  })
})
