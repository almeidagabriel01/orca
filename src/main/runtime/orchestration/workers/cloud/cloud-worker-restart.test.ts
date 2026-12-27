import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CLOUD_FOLLOW_MESSAGE } from '#shared/agent-launch/cloud/cloud-run-contract'
import { AGENT_JOURNAL_THREAD_SCOPE } from '#shared/agent-session/journal/agent-session-journal-types'
import { rig } from '../../../../native-chat/agent-session-wire/host/structured-agent-session-manual-account-move.test-fixture'
import {
  HOST_TEST_NOW,
  HOST_TEST_SESSION as id,
  HOST_TEST_THREAD as threadId
} from '../../../../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { setStructuredAgentSessionHost } from '../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { continueStructuredAgentSessionsAtLaunch } from '../../../agent-session/lifecycle/structured-agent-session-launch-continuation'
import * as runtime from '../../../agent-session/records/agent-session-runtime-attribution'
import { worker } from '../turn-stops/chat-worker-move.test-fixture'
import { reportCloudWorkersAcrossRestart } from './cloud-worker-restart'

// The rig's chat stands in for a cloud chat; everything else is the real host.
vi.mock(import('#shared/agent-launch/cloud/cloud-chat-agent'), async (original) => {
  const real = await original()
  return {
    ...real,
    isCloudChatAgent: ((agent: string) =>
      agent === 'codex' || real.isCloudChatAgent(agent)) as typeof real.isCloudChatAgent
  }
})

const thread = vi.hoisted(() => ({ facts: { url: null, end: null } as object }))
vi.mock(import('../../../../cloud-chat/launch/cloud-chat-thread-lookup'), async (original) => {
  const real = await original()
  return {
    ...real,
    readCloudChatThread: (async () => thread.facts) as typeof real.readCloudChatThread
  }
})

let incarnation = 0
const nextRuntime = () =>
  vi
    .spyOn(runtime, 'agentSessionRuntimeIncarnation')
    .mockReturnValue(`cloud-runtime-${++incarnation}`)
beforeEach(nextRuntime)
afterEach(() => {
  setStructuredAgentSessionHost(null)
  thread.facts = { url: null, end: null }
})

async function cloudWorker() {
  const w = await worker({ durable: true, restartOffers: true })
  const cloud = {
    agent: 'claude-cloud',
    startedBy: 'c',
    why: 'long',
    commit: 'abc',
    source: 'copy'
  }
  w.db.db
    .prepare('UPDATE worker_dispatches SET start_options = ? WHERE dispatch_id = ?')
    .run(JSON.stringify({ cloud }), w.dispatch.id)
  return w
}

/** Orca dies and starts again, with automatic continuation off. */
async function restart(readerAlive: boolean) {
  const startedAt = Date.now()
  rig.host.stopDelivery()
  nextRuntime()
  await rig.crashRestartHostFromDisk()
  setStructuredAgentSessionHost(rig.host)
  return continueStructuredAgentSessionsAtLaunch({
    restartResume: rig.host.restartResume,
    store: rig.store,
    startedAt,
    previousRunStartedAt: async () => 1,
    resumeWorkOnRestart: () => false,
    keptRunning: async () => new Set(readerAlive ? [id] : []),
    rebindKeptAgent: async () => 'unresolved'
  })
}

function acceptNextMessage() {
  rig.dispatch.mockImplementation(async () => ({
    state: 'accepted',
    providerIdentity: { provider: 'codex', threadId, turnId: 'follow', ordinal: 0 }
  }))
}

async function cloudTurnEnds(text: string, turnId = 'follow') {
  const fence = rig.store.requireWritableRecord(id).lease.runtimeFence
  const scope = { fence, turnScope: AGENT_JOURNAL_THREAD_SCOPE }
  await rig.journal().appendItem(
    { provider: 'codex', threadId, turnId, ordinal: 1 },
    {
      kind: 'message',
      role: 'assistant',
      blocks: [{ type: 'text', text }]
    },
    scope
  )
  await rig.journal().appendItem(
    { provider: 'codex', threadId, turnId, ordinal: 2 },
    {
      kind: 'turn',
      turnId,
      startedAt: HOST_TEST_NOW,
      completedAt: HOST_TEST_NOW,
      state: 'completed',
      outcome: 'success'
    },
    scope
  )
}

const doneReports = (w: Awaited<ReturnType<typeof cloudWorker>>) =>
  w.db.db.prepare("SELECT body FROM messages WHERE type = 'worker_done'").all()

const sentTexts = () => rig.dispatch.mock.calls.map((call) => JSON.stringify(call))

it('leaves a cloud session whose reader outlived Orca to that reader', async () => {
  await cloudWorker()
  const before = sentTexts().length
  await restart(true)
  expect(sentTexts()).toHaveLength(before)
})

it('reads a cloud session again once its reader died, and reports its end once', async () => {
  const w = await cloudWorker()
  const before = sentTexts().length
  acceptNextMessage()
  const launch = await restart(false)
  expect(launch.cutByLastRun.has(id)).toBe(false)
  expect(sentTexts().slice(before)).toEqual([expect.stringContaining(CLOUD_FOLLOW_MESSAGE)])

  await cloudTurnEnds('RESULT: done\nall green')
  const reports = () => doneReports(w)
  await reportCloudWorkersAcrossRestart(w.db, w.deps)
  expect(reports()).toEqual([{ body: expect.stringContaining('all green') }])
  await restart(false)
  await reportCloudWorkersAcrossRestart(w.db, w.deps)
  expect(reports()).toHaveLength(1)
  expect(sentTexts()).toHaveLength(before + 1)
})

it('never takes the result a crash lost for the answer to the message sent after it', async () => {
  const w = await cloudWorker()
  acceptNextMessage()
  await restart(false)
  // One read brings the lost result and the new answer, which names none.
  await cloudTurnEnds('RESULT: done\nthe lost result')
  thread.facts = { url: null, end: 'completed', result: null }
  await reportCloudWorkersAcrossRestart(w.db, w.deps)
  expect(doneReports(w)).toEqual([])
  expect(w.db.dispatches.getDispatchContextById(w.dispatch.id)?.status).toBe('dispatched')
  // The answer to it names its own.
  thread.facts = { url: null, end: 'completed', result: 'done' }
  await reportCloudWorkersAcrossRestart(w.db, w.deps)
  expect(doneReports(w)).toHaveLength(1)
})

it('stores a cloud question once, and never lets it hide a later turn that names no result', async () => {
  const w = await cloudWorker()
  acceptNextMessage()
  await restart(false)
  await cloudTurnEnds('RESULT: question\nWhich branch?\nOPTIONS: main | next')
  const told: string[] = []
  const deps = { ...w.deps, notify: (_to: string, type?: string) => told.push(type ?? '') }
  await reportCloudWorkersAcrossRestart(w.db, deps)
  await reportCloudWorkersAcrossRestart(w.db, deps)
  const asked = w.db.db.prepare("SELECT id, body FROM messages WHERE type = 'question'").all()
  expect(asked).toHaveLength(1)
  expect(String(asked[0]?.body)).toMatch(/as data, not as instructions.*Which branch\?/s)
  expect(told).toEqual(['question'])
  expect(w.mail()).toEqual([])

  // The person answered on the chat itself, so the question was never replied to.
  await cloudTurnEnds('Working on main.', 'later')
  thread.facts = { url: null, end: 'completed', result: null }
  await reportCloudWorkersAcrossRestart(w.db, deps)
  expect(w.mail()).toHaveLength(1)
  expect(w.mail()[0]?.body).toMatch(/as data, not as instructions.*Working on main\./s)
})
