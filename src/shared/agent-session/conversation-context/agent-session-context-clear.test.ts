import { describe, expect, it } from 'vitest'
import type { AgentJournalItemBody } from '../journal/agent-session-journal-types'
import {
  agentSessionHasOlderTranscript,
  agentSessionTranscriptRows,
  latestAgentSessionContextClearSequence
} from './agent-session-context-clear'
import { AGENT_SESSION_AGENT_SWITCH_PRESENTATION } from './agent-session-agent-switch'

const boundary = { operationId: 'op', afterFence: 1, clearedAt: 1 }
const row = (sequence: number, body: AgentJournalItemBody) => ({ sequence, body })
const said = (text: string): AgentJournalItemBody => ({ kind: 'status', text })

function chatThenDivider(presentation: string) {
  return [
    row(1, said('earlier question')),
    row(2, said('earlier answer')),
    row(3, { kind: 'status', text: 'divider', presentation, contextClear: boundary }),
    row(4, said('next answer'))
  ]
}

describe('agent switch divider', () => {
  it('keeps the earlier chat on screen while still ending the provider context', () => {
    const items = chatThenDivider(AGENT_SESSION_AGENT_SWITCH_PRESENTATION)
    expect(agentSessionTranscriptRows(items).map((item) => item.sequence)).toEqual([1, 2, 3, 4])
    expect(agentSessionHasOlderTranscript(items, true)).toBe(true)
    expect(latestAgentSessionContextClearSequence(items)).toBe(3)
  })

  it('a /clear still starts the transcript at its divider', () => {
    const items = chatThenDivider('context-cleared')
    expect(agentSessionTranscriptRows(items).map((item) => item.sequence)).toEqual([3, 4])
    expect(agentSessionHasOlderTranscript(items, true)).toBe(false)
  })
})
