import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import { createRootDispatch } from '../../../../orchestration/db/root-dispatch-test-fixture'
import { retireCoordinatorChatRuns } from '../../../../orchestration/db/runs/retired-coordinator-runs'
import { handOverCoordinatorChatRuns } from '../../../../orchestration/db/runs/run-coordinator-handover'
import { startRestingQuestionReconciler } from '../../../../orchestration/mailbox/questions/question-reconciler.test-fixture'
import { createOrchestrationRpcHarness } from '../rpc-test-harness'
import { caller, DOCS_CHAT, RANGER_CHAT, WORKER } from './bot-recipient.test-fixture'
import { workerAskNotices } from './worker-ask-notices'
import type { OrchestrationDb } from '../../../../orchestration/db/orchestration-db'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function setupCoordinator(reads: { chatReceiving?: () => string } = {}) {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  const harness = createOrchestrationRpcHarness()
  const { db, runtime } = harness.setup(false)
  const coordinator = caller(DOCS_CHAT)
  const chat = { runtime, orchestrationCaller: coordinator }
  const run = db.createRun({
    objective: 'Review',
    coordinatorHandle: null,
    coordinatorPaneKey: null,
    coordinatorOrcaSessionId: coordinator.orcaSessionId
  })
  let running = true
  const { reconciler, stop } = startRestingQuestionReconciler(
    db,
    async (taker) => workerAskNotices(runtime, taker),
    { chatRunning: async () => running, ...reads }
  )
  onTestFinished(() => {
    stop()
    harness.cleanup()
  })

  const from = coordinator.address
  const reply = (id: string) => harness.call('orchestration.reply', { from, id, body: 'Yes' }, chat)
  const send = (dispatchId: string, type: 'handoff' | 'status' | 'question', threadId?: string) =>
    harness.call(
      'orchestration.send',
      { from, to: `dispatch:${dispatchId}`, type, threadId, subject: 'Waiting on owner' },
      chat
    )
  async function take(id: string) {
    running = true
    db.markAsRead([id], { kind: 'session', sessionId: DOCS_CHAT })
    await Promise.resolve()
    await reconciler.settled()
  }
  async function endTurn() {
    running = false
    reconciler.chatObserved(DOCS_CHAT, false)
    await reconciler.settled()
  }
  return { db, runtime, run, harness, reconciler, send, take, endTurn, reply }
}

function setupTerminalCoordinator() {
  const harness = createOrchestrationRpcHarness()
  const { db, runtime } = harness.setup(false)
  const handle = 'term_coordinator'
  const paneKey = 'tab_c:leaf_c'
  const terminal = {
    ptyId: 'pty-c',
    paneKeys: [paneKey],
    asking: false,
    takesInput: true,
    working: false,
    closed: false
  }
  const { reconciler, stop } = startRestingQuestionReconciler(
    db,
    async (taker) => workerAskNotices(runtime, taker),
    { terminal: (id) => (id === handle && !terminal.closed ? terminal : null) }
  )
  onTestFinished(() => {
    stop()
    harness.cleanup()
  })
  function createRun() {
    return db.createRun({
      objective: 'Review',
      coordinatorHandle: handle,
      coordinatorPaneKey: paneKey
    })
  }
  async function takeAsk(run: ReturnType<typeof createRun>) {
    const task = db.createTask({ spec: 'Ship', runId: run.id })
    const askerHandle = `term_worker_${task.id}`
    const dispatch = createRootDispatch(db, task.id, askerHandle)
    const { message } = db.createQuestion({
      runId: run.id,
      dispatchId: dispatch.id,
      askerHandle,
      question: 'Ship?'
    })
    db.markAsRead([message.id], { kind: 'terminal', handle })
    await Promise.resolve()
    await reconciler.settled()
    return message.id
  }
  async function observe(working: boolean) {
    terminal.working = working
    reconciler.terminalChanged(`terminal:${handle}`, working)
    await reconciler.settled()
  }
  return { db, runtime, terminal, createRun, takeAsk, observe }
}

it('waits for the terminal turn that read the ask before reporting an unanswered question', async () => {
  const { db, createRun, takeAsk, observe } = setupTerminalCoordinator()
  const run = createRun()
  const answered = await takeAsk(run)
  await observe(false)
  expect(db.getQuestion(answered)?.told).toBeNull()
  await observe(true)
  db.answerQuestion({
    messageId: answered,
    runId: run.id,
    consumerGeneration: run.consumer_generation,
    body: 'Yes'
  })
  await observe(false)
  expect(db.getQuestion(answered)).toMatchObject({ status: 'answered', told: null })

  const unanswered = await takeAsk(run)
  expect(db.getQuestion(unanswered)?.told).toBeNull()
  await observe(true)
  await observe(false)
  // First the coordinator is asked again; only the turn after that tells the worker.
  expect(db.getMessageById(`msg_reminder_${unanswered}`)).toBeDefined()
  expect(db.getQuestion(unanswered)?.told).toBeNull()
  db.markAsRead([`msg_reminder_${unanswered}`], {
    kind: 'terminal',
    handle: 'term_coordinator'
  })
  await observe(true)
  await observe(false)
  expect(db.getQuestion(unanswered)?.told).toBe('unanswered')
})

type Hold = 'threaded' | 'unthreaded' | 'question' | 'none'

function setup() {
  const { db, runtime, run, harness, reconciler, send, take, endTurn, reply } = setupCoordinator()
  const worker = caller(WORKER)
  const task = db.createTask({ spec: 'Ship', runId: run.id })
  const dispatch = createRootDispatch(db, task.id, worker.address)
  async function ask(hold: Hold, wait = true) {
    const answer = harness.call(
      'orchestration.ask',
      { from: worker.address, question: 'Ship?', wait, timeoutMs: 1000 },
      { runtime, orchestrationCaller: worker }
    )
    const id = db.getUnreadRunMailbox(run.id)[0]!.id
    await take(id)
    if (hold !== 'none') {
      const type = hold === 'question' ? 'question' : 'handoff'
      await send(dispatch.id, type, hold === 'unthreaded' ? undefined : id)
    }
    await endTurn()
    return { id, answer }
  }
  return { db, run, reconciler, ask, reply }
}

it('holds a default ask only by coordinator mail threaded to it, until the reply', async () => {
  const { db, ask, reply } = setup()
  const unthreaded = await ask('unthreaded', false)
  await expect(unthreaded.answer).resolves.toMatchObject({ pending: true })
  expect(db.getQuestion(unthreaded.id)?.told).toBe('unanswered')

  const held = await ask('threaded', false)
  expect(db.getQuestion(held.id)).toMatchObject({ status: 'pending', told: null })
  await reply(held.id)
  expect(db.getQuestion(held.id)).toMatchObject({ status: 'answered', answer_body: 'Yes' })
})

it('keeps ask --wait open for a threaded hold until the reply, but not for the next ask', async () => {
  const { ask, reply } = setup()
  const first = await ask('threaded')
  await reply(first.id)
  await expect(first.answer).resolves.toMatchObject({ answer: 'Yes', timedOut: false })

  const next = await ask('none')
  await expect(next.answer).resolves.toMatchObject({ told: 'unanswered', timedOut: false })
})

it('ends ask --wait at once after unthreaded mail, and at its timeout after a hold', async () => {
  const { ask } = setup()
  const unthreaded = await ask('unthreaded')
  await expect(unthreaded.answer).resolves.toMatchObject({ told: 'unanswered', timedOut: false })

  const held = await ask('threaded')
  await vi.advanceTimersByTimeAsync(1000)
  await expect(held.answer).resolves.toMatchObject({ answer: null, timedOut: true })
})

it('releases a held wait when the coordinator is retired', async () => {
  const { db, reconciler, ask } = setup()
  const held = await ask('threaded')
  expect(db.getQuestion(held.id)?.told).toBeNull()
  retireCoordinatorChatRuns(db, DOCS_CHAT)
  await Promise.resolve()
  await reconciler.settled()
  await expect(held.answer).resolves.toMatchObject({ told: 'unanswered', timedOut: false })
})

it('ends ask --wait at once after a threaded question back, which the asker cannot read while waiting', async () => {
  const { db, ask } = setup()
  const asked = await ask('question')
  await expect(asked.answer).resolves.toMatchObject({ told: 'unanswered', timedOut: false })
  expect(db.getQuestion(asked.id)?.status).toBe('pending')
})

const NEXT_CHAT = caller(RANGER_CHAT).orcaSessionId

it.each([
  [
    'handed over to another chat',
    (db: OrchestrationDb) =>
      handOverCoordinatorChatRuns(db, caller(DOCS_CHAT).orcaSessionId, NEXT_CHAT)
  ],
  [
    'rebound by run-use',
    (db: OrchestrationDb, runId: string) =>
      db.bindRun({
        runId,
        coordinatorHandle: null,
        coordinatorPaneKey: null,
        coordinatorOrcaSessionId: NEXT_CHAT
      })
  ]
])('releases a held wait when its Run is %s', async (_, rebind) => {
  const { db, run, reconciler, ask } = setup()
  const held = await ask('threaded')
  expect(db.getQuestion(held.id)?.told).toBeNull()
  rebind(db, run.id)
  await Promise.resolve()
  await reconciler.settled()
  await expect(held.answer).resolves.toMatchObject({ told: 'unanswered', timedOut: false })
})

function setupPaired() {
  const { db, runtime, run, send, take, endTurn, reply } = setupCoordinator()
  vi.spyOn(runtime, 'ensureOrchestrationFederationRelay').mockImplementation(() => {})
  function startWorker() {
    const { dispatch } = db.createStartingWorkerDispatch({
      creator: { kind: 'system' },
      maxDepth: 1,
      taskId: db.createTask({ spec: 'Ship remotely', runId: run.id }).id,
      startOptions: { agent: 'codex' },
      federation: {
        environmentId: 'env_box',
        environmentName: 'Build Box',
        peerFingerprint: 'fp_box',
        protocolVersion: 3
      }
    })
    db.reconcileFederatedWorkerStart({ dispatchId: dispatch.id, state: 'ready', stage: 'ready' })
    return dispatch.id
  }
  const dispatchId = startWorker()
  async function ask(sequence: number) {
    const { message } = db.importFederatedRelayItem({
      dispatchId,
      sequence,
      message: {
        id: `relay_question_${sequence}`,
        runId: run.id,
        from: `dispatch:${dispatchId}`,
        to: `run:${run.id}`,
        type: 'question',
        subject: 'Question',
        body: 'Ship?',
        priority: 'normal'
      },
      lifecycle: { kind: 'none' }
    })
    await take(message.id)
    return message.id
  }
  const pending = () => db.listPendingFederationRelay(dispatchId, 'to_worker')
  return { db, run, dispatchId, startWorker, ask, send, endTurn, reply, pending }
}

it('holds a paired ask only by relayed coordinator mail threaded to it, until the reply', async () => {
  const { db, dispatchId, ask, send, endTurn, reply, pending } = setupPaired()
  const unthreaded = await ask(1)
  await send(dispatchId, 'handoff')
  await endTurn()
  expect(db.getQuestion(unthreaded)?.told).toBe('unanswered')

  const id = await ask(2)
  await send(dispatchId, 'handoff', id)
  db.acknowledgeFederationRelay({ dispatchId, direction: 'to_worker', throughSequence: 3 })
  await endTurn()
  expect(pending()).toEqual([])
  expect(db.getQuestion(id)).toMatchObject({ status: 'pending', told: null })

  await reply(id)
  expect(pending()).toMatchObject([{ kind: 'reply' }])
  expect(JSON.parse(pending()[0]!.payload)).toMatchObject({ questionId: id, body: 'Yes' })
})

it('holds only the matching paired thread despite a run notice and another dispatch’s mail', async () => {
  const { db, run, dispatchId, startWorker, ask, send, endTurn, pending } = setupPaired()
  const id = await ask(1)
  const held = await ask(2)
  await send(startWorker(), 'handoff', id)
  await send(dispatchId, 'status', held)
  const mail = JSON.parse(pending()[0]!.payload)
  db.enqueueFederationRelay({
    dispatchId,
    direction: 'to_worker',
    kind: 'control_message',
    payload: JSON.stringify({ ...mail, from: `run:${run.id}`, threadId: id })
  })
  await endTurn()
  expect(db.getQuestion(held)?.told).toBeNull()
  expect(db.getQuestion(id)?.told).toBe('unanswered')
  expect(JSON.parse(pending()[2]!.payload)).toMatchObject({ type: 'status', threadId: id })
})

function askFrom(db: OrchestrationDb, runId: string) {
  const task = db.createTask({ spec: 'Ship', runId })
  const dispatch = createRootDispatch(db, task.id, WORKER)
  const { message } = db.createQuestion({
    runId,
    dispatchId: dispatch.id,
    askerHandle: WORKER,
    question: 'Ship?'
  })
  return { id: message.id, dispatchId: dispatch.id, mailbox: `dispatch:${dispatch.id}` }
}

const reachableChat = { chatReceiving: () => DOCS_CHAT }
const readByCoordinator = { kind: 'session', sessionId: DOCS_CHAT } as const

it('asks the coordinator again before telling the worker, which is never told to decide', async () => {
  const { db, run, take, endTurn, reply } = setupCoordinator(reachableChat)
  const { id, dispatchId, mailbox } = askFrom(db, run.id)
  await take(id)
  await endTurn()

  expect(db.getUnreadRunMailbox(run.id).map((m) => m.id)).toContain(`msg_reminder_${id}`)
  expect(db.getQuestion(id)).toMatchObject({ status: 'pending', told: null })
  expect(db.getAllMessagesForHandle(mailbox)).toEqual([])

  db.markAsRead([`msg_reminder_${id}`], readByCoordinator)
  await endTurn()

  expect(db.getAllMessagesForHandle(mailbox).map((m) => m.body)).toEqual([
    expect.stringContaining('Do not decide it yourself')
  ])
  // The notice doesn't turn the worker's waiting turn end into a stop report.
  expect(db.awaitsAnswerToLatestQuestion(dispatchId)).toBe(true)

  await reply(id)
  expect(db.getQuestion(id)).toMatchObject({ status: 'answered', answer_body: 'Yes' })
})

it('does not ask the coordinator twice across a restart', async () => {
  const { db, runtime, run, take, endTurn } = setupCoordinator(reachableChat)
  const { id } = askFrom(db, run.id)
  await take(id)
  await endTurn()
  db.markAsRead([`msg_reminder_${id}`], readByCoordinator)

  const restarted = startRestingQuestionReconciler(
    db,
    async (taker) => workerAskNotices(runtime, taker),
    reachableChat
  )
  onTestFinished(restarted.stop)
  await restarted.reconciler.settled()

  expect(db.getQuestion(id)).toMatchObject({ status: 'pending', told: 'unanswered' })
})

it('tells the worker at once, without a reminder, when the coordinator cannot be woken', async () => {
  const { db, run, take, endTurn } = setupCoordinator()
  const { id, mailbox } = askFrom(db, run.id)
  await take(id)
  await endTurn()

  expect(db.getMessageById(`msg_reminder_${id}`)).toBeUndefined()
  expect(db.getQuestion(id)).toMatchObject({ status: 'pending', told: 'unanswered' })
  expect(db.getAllMessagesForHandle(mailbox).map((m) => m.body)).toEqual([
    expect.stringContaining('Tell your owner')
  ])
})

it('ends a wait note only when the coordinator terminal closes', async () => {
  const { db, terminal, createRun, takeAsk, observe } = setupTerminalCoordinator()
  const run = createRun()
  await observe(true)
  const id = await takeAsk(run)
  const dispatchId = db.getQuestion(id)!.dispatch_id
  db.insertMessage({
    from: `run:${run.id}`,
    to: `dispatch:${dispatchId}`,
    subject: 'Asking the user',
    body: 'Wait.',
    threadId: id,
    runId: run.id
  })
  await observe(false)
  expect(db.getQuestion(id)?.told).toBeNull()

  terminal.closed = true
  await observe(false)

  expect(db.getQuestion(id)).toMatchObject({ status: 'pending', told: 'unanswered' })
})

it('answers the question when the coordinator replies to the reminder itself', async () => {
  const { db, run, take, endTurn, reply } = setupCoordinator(reachableChat)
  const { id } = askFrom(db, run.id)
  await take(id)
  await endTurn()

  await reply(`msg_reminder_${id}`)

  expect(db.getQuestion(id)).toMatchObject({ status: 'answered', answer_body: 'Yes' })
})

it.each(['orca', 'orca-ide'] as const)(
  'names the holder terminal CLI (%s) in both commands of the reminder',
  async (cliCommand) => {
    const { db, runtime, createRun, takeAsk, observe } = setupTerminalCoordinator()
    vi.spyOn(runtime, 'getTerminalOrchestrationCliTarget').mockReturnValue({
      cliCommand,
      runsOnNativeWindows: false
    })
    const run = createRun()
    await observe(true)
    const id = await takeAsk(run)
    await observe(false)

    const body = db.getMessageById(`msg_reminder_${id}`)?.body
    expect(body).toContain(`Answer with: ${cliCommand} orchestration reply --id ${id}`)
    expect(body).toContain(`waiting with: ${cliCommand} orchestration send --to dispatch:`)
  }
)
