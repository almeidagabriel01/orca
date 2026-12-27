// What a person reads of a cloud session: never the lines it writes for Orca, nor "failed" for a
// session Orca lost sight of.
import { expect, it, vi } from 'vitest'

vi.mock('../telemetry/client', () => ({ track: vi.fn() }))
vi.mock('../telemetry/cohort-classifier', () => ({ getCohortAtEmit: () => ({}) }))

import { cloudResultCanCome } from '#shared/agent-launch/cloud/cloud-run-contract'
import { CLOUD_READ_AGAIN_MESSAGE } from '#shared/agent-launch/cloud/cloud-read-actions'
import { agentSessionFailureFact } from '#shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureWords } from '#shared/agent-session/failures/agent-session-failure-words'
import { agentJournalItemKey } from '#shared/agent-session/journal/agent-session-journal-item-key'
import type {
  AgentJournalItemBody,
  AgentJournalRenderItem
} from '#shared/agent-session/journal/agent-session-journal-types'
import { latestStructuredAgentSessionAssistantMessage } from '#shared/agent-session/requests/structured-agent-session-latest-request'
import { selectStructuredAgentTurnBars } from '#shared/agent-session/view/structured-agent-session-turn-timing'
import { openCloudAnswers } from '#shared/native-chat/transcript/messages/cloud-answers'
import { projectStructuredAgentStartItem } from '#shared/native-chat/transcript/messages/structured-agent-start-projection'
import { agentVerdictDisplayMark } from '#shared/agent-status/lifecycle/agent-main-agent-verdict'
import { chatPaneKey } from '#shared/agent-session/view/structured-agent-session-projection'
import { AgentHookServer } from '../agent-hooks/server/agent-hook-server'
import { withStructuredChatStatus } from '../runtime/session-lifecycle/projection/runtime-mobile-structured-tab-status'
import { buildNotificationOptions } from '../notifications/notification-options'

let sequence = 0
const row = (
  itemId: string,
  body: AgentJournalItemBody,
  turnItemId?: string
): AgentJournalRenderItem =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the readers under test use only these fields.
  ({
    itemId,
    sequence: ++sequence,
    revision: 1,
    observedAt: 1,
    body,
    ...(turnItemId ? { turnScope: { kind: 'turn', turnItemId } } : {})
  }) as unknown as AgentJournalRenderItem

const wrote = (agent: 'claude' | 'claude-cloud') =>
  agentJournalItemKey({
    provider: 'legacy',
    agent,
    sessionId: 's',
    recordId: String(sequence)
  })

const said = (role: 'user' | 'assistant', text: string, itemId = wrote('claude-cloud')) =>
  row(itemId, { kind: 'message', role, blocks: [{ type: 'text', text }] })

const shown = (...items: AgentJournalRenderItem[]) =>
  items.flatMap((item) => projectStructuredAgentStartItem(item) ?? [])

const texts = (...items: AgentJournalRenderItem[]) =>
  shown(...items).map(({ blocks }) => blocks.map((b) => (b.type === 'text' ? b.text : '')).join())

const QUESTION = "Keep it?\n\n**RESULT: question**\nOPTIONS: Keep R&D | It's fine"

it('hides only the lines Orca acted on, in the chat and in previews', () => {
  const question = said('assistant', QUESTION)
  expect(texts(question)).toEqual(['Keep it?'])
  expect(latestStructuredAgentSessionAssistantMessage([question])).toBe('Keep it?')
  expect(texts(said('assistant', 'RESULT: done'))).toEqual([])
  expect(
    latestStructuredAgentSessionAssistantMessage([
      said('assistant', 'Fixed.'),
      said('assistant', 'RESULT: done')
    ])
  ).toBe('Fixed.')
  // Words about the lines, and any row the cloud didn't write, stay as they are.
  for (const text of ['I end with RESULT: done later', 'OPTIONS: a | b', 'RESULT: maybe']) {
    expect(texts(said('assistant', text))).toEqual([text])
  }
  expect(texts(said('assistant', QUESTION, wrote('claude')))).toEqual([QUESTION])
  expect(texts(said('user', QUESTION))).toEqual([QUESTION])
})

it('offers the answers of the last question until something answers it', () => {
  const question = said('assistant', QUESTION)
  const answers = ['Keep R&D', "It's fine"]
  const open = (...after: AgentJournalRenderItem[]) =>
    openCloudAnswers(shown(said('user', 'task'), question, ...after), 'waiting')?.answers
  expect(open()).toEqual(answers)
  // Orca's own "read it again" was never sent to the session.
  expect(open(said('user', CLOUD_READ_AGAIN_MESSAGE))).toEqual(answers)
  expect(open(said('user', 'keep it'))).toBeUndefined()
  // Later words left the question behind.
  expect(open(said('assistant', 'Going on.'))).toBeUndefined()
  for (const state of ['working', 'done', 'unreadable', undefined] as const) {
    expect(openCloudAnswers(shown(question), state)).toBeNull()
  }
  const unsent = { ...shown(said('user', 'keep it'))[0]!, unsent: true as const }
  expect(openCloudAnswers([...shown(question), unsent], 'waiting')?.answers).toEqual(answers)
})

it('brings a result only from a session that finished', () => {
  const cloud = { url: 'https://claude.ai/code/session_1' }
  const can = (status: string, more: Parameters<typeof cloudResultCanCome>[0]['cloud']) =>
    cloudResultCanCome({ status, cloud: more })
  expect(can('idle', { ...cloud, readState: 'done' })).toBe(true)
  expect(can('idle', { ...cloud, readState: 'failed' })).toBe(true)
  expect(can('idle', {})).toBe(false)
  expect(can('working', { ...cloud, readState: 'done' })).toBe(false)
  for (const readState of ['working', 'waiting', 'unreadable'] as const) {
    expect(can('idle', { ...cloud, readState })).toBe(false)
  }
})

it('never calls a session Orca can’t read failed', () => {
  const lost = agentSessionFailureFact('providerResponseFailed', { cloudUnreadable: true })
  const failed = agentSessionFailureFact('providerResponseFailed', {})
  const turn = (failure: typeof lost) => {
    const user = said('user', 'task', 'user-1')
    const record = row(
      'turn-1',
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a settled turn, as the journal holds it.
      {
        kind: 'turn',
        turnId: 't1',
        userItemId: 'user-1',
        state: 'completed',
        startedAt: 1000,
        completedAt: 10_000,
        outcome: 'failure'
      } as AgentJournalItemBody
    )
    const status = row(
      'status-1',
      { kind: 'status', ...agentSessionFailureWords(failure, { surface: 'row' }) },
      'turn-1'
    )
    const items = [user, record, status]
    return {
      bars: [...selectStructuredAgentTurnBars(items, [], null).settledTurns.values()],
      rows: shown(status).length
    }
  }
  expect(turn(lost)).toEqual({ bars: [null], rows: 0 })
  expect(turn(failed)).toMatchObject({ bars: [{ workedSeconds: 9 }], rows: 1 })

  const notice = (agentFailure: typeof lost) =>
    JSON.stringify(
      buildNotificationOptions({
        source: 'agent-task-complete',
        agentType: 'claude',
        agentState: 'done',
        agentTurnOutcome: 'failure',
        worktreeLabel: 'w',
        agentFailure
      })
    )
  expect(notice(lost)).not.toMatch(/fail|couldn/i)
  expect(notice(lost)).toContain('Orca doesn’t know if Claude is working')
  expect(notice(failed)).toContain('failed')
})

it('tells the phone Orca can’t read the session, not that it failed', () => {
  const sessionId = '22222222-2222-4222-8222-222222222222'
  const server = new AgentHookServer()
  const mark = (readState: 'unreadable' | 'failed') => {
    server.ingestStructuredStatus(
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the fields a settled cloud chat publishes.
      {
        sessionId,
        workspaceId: 'w',
        agent: 'claude-cloud',
        status: 'idle',
        turnOutcome: 'failure',
        latestPrompt: 'task',
        updatedAt: Date.now(),
        cloud: { readState }
      } as Parameters<AgentHookServer['ingestStructuredStatus']>[0],
      {
        kind: 'structured-session',
        sessionId,
        workspaceId: 'w',
        workspaceKind: 'git-worktree',
        executionHostId: 'local',
        wslDistro: null
      }
    )
    const tab = withStructuredChatStatus(
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the session is read.
      { type: 'agent-session', sessionId } as Parameters<typeof withStructuredChatStatus>[0],
      'w',
      (paneKey) => server.getStatusSnapshotForPane(paneKey)
    )
    expect(server.getStatusSnapshotForPane(chatPaneKey(sessionId))).toHaveLength(1)
    return tab.chatStatus && agentVerdictDisplayMark(tab.chatStatus)
  }
  expect(mark('failed')).toBe('failed')
  expect(mark('unreadable')).toBe('unconfirmed')
  expect(mark('failed')).toBe('failed')
})
