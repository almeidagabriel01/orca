import { afterEach, expect, it, vi } from 'vitest'
import {
  readWorkerResumeSession,
  recordWorkerResumeSession
} from '../../../../../orchestration/db/dispatch-context/worker-follow-up-lineage'
import { createWorkerReleaseFixture } from '../release/worker-release.test-fixture'
import { reopenWorkerTerminal } from './worker-follow-up-placement'

afterEach(() => vi.restoreAllMocks())

const exact = (agent: 'claude' | 'codex') => ({
  paneKey: 'p',
  processIncarnation: 'i',
  connectionId: null,
  agent,
  providerSession: {
    key: 'session_id' as const,
    id: 'conv-1',
    transcriptPath: '/tmp/conv-1.jsonl'
  },
  observedAt: 0
})

function resourceOf(fx: ReturnType<typeof createWorkerReleaseFixture>, dispatchId: string) {
  const resource = fx.db.workerTerminals.getWorkerTerminalResourceByOwner(dispatchId)
  if (!resource) {
    throw new Error('no worker resource')
  }
  return resource
}

it('keeps the 9router agent a worker terminal launched as, across later captures', async () => {
  const fx = createWorkerReleaseFixture()
  const { dispatchId } = await fx.startWorker()
  const { id } = resourceOf(fx, dispatchId)
  recordWorkerResumeSession(fx.db, id, exact('claude'), 'nine-router')
  expect(
    readWorkerResumeSession(fx.db.workerTerminals.getWorkerTerminalResource(id))
  ).toMatchObject({
    agent: 'claude',
    launchAgent: 'nine-router'
  })
  // The pane is gone by the next capture: it names no launch, and the stored one stands.
  recordWorkerResumeSession(fx.db, id, exact('claude'))
  expect(
    readWorkerResumeSession(fx.db.workerTerminals.getWorkerTerminalResource(id))?.launchAgent
  ).toBe('nine-router')
  // Another conversation is not the router's.
  recordWorkerResumeSession(fx.db, id, exact('codex'))
  expect(
    readWorkerResumeSession(fx.db.workerTerminals.getWorkerTerminalResource(id))?.launchAgent
  ).toBeUndefined()
  fx.db.close()
})

it('records no launch agent for a stock CLI pane, and ignores a forged one', async () => {
  const fx = createWorkerReleaseFixture()
  const { dispatchId } = await fx.startWorker()
  const { id } = resourceOf(fx, dispatchId)
  recordWorkerResumeSession(fx.db, id, exact('claude'))
  expect(
    readWorkerResumeSession(fx.db.workerTerminals.getWorkerTerminalResource(id))?.launchAgent
  ).toBeUndefined()
  fx.db.db.prepare('UPDATE worker_terminal_resources SET resume_session = ? WHERE id = ?').run(
    JSON.stringify({
      agent: 'claude',
      providerSession: exact('claude').providerSession,
      connectionId: null,
      launchAgent: 'opencode'
    }),
    id
  )
  expect(
    readWorkerResumeSession(fx.db.workerTerminals.getWorkerTerminalResource(id))?.launchAgent
  ).toBeUndefined()
  fx.db.close()
})

it('reopens the terminal as the 9router agent, and a stock one as itself', async () => {
  const fx = createWorkerReleaseFixture()
  const { dispatchId } = await fx.startWorker()
  const { id } = resourceOf(fx, dispatchId)
  const resume = vi.fn().mockResolvedValue({ ok: true, handle: 'term_w', paneKey: 'k', ptyId: 'p' })
  for (const launchAgent of ['nine-router', undefined] as const) {
    // A fresh worker each time: a later capture keeps the launch an earlier one saw.
    fx.db.db
      .prepare('UPDATE worker_terminal_resources SET resume_session = NULL WHERE id = ?')
      .run(id)
    recordWorkerResumeSession(fx.db, id, exact('claude'), launchAgent)
    const session = readWorkerResumeSession(fx.db.workerTerminals.getWorkerTerminalResource(id))
    if (!session) {
      throw new Error('no session')
    }
    await reopenWorkerTerminal(
      { resumeAgentSessionInWorkspace: resume },
      'repo::worktree',
      session,
      'd1'
    )
  }
  expect(resume.mock.calls[0]?.[1]).toMatchObject({ agent: 'claude', launchAgent: 'nine-router' })
  expect(resume.mock.calls[1]?.[1]).not.toHaveProperty('launchAgent')
  fx.db.close()
})
