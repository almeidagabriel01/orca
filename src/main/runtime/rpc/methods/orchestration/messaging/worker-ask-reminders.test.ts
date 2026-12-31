import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import { createRootDispatch } from '../../../../orchestration/db/root-dispatch-test-fixture'
import { startRestingQuestionReconciler } from '../../../../orchestration/mailbox/questions/question-reconciler.test-fixture'
import { createOrchestrationRpcHarness } from '../rpc-test-harness'
import { caller, DOCS_CHAT, WORKER } from './bot-recipient.test-fixture'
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
  const run = db.runs.createRun({
    objective: 'Review',
    coordinatorHandle: null,
    coordinatorPaneKey: null,
    coordinatorOrcaSessionId: coordinator.orcaSessionId
  })
  let turn: boolean | 'awaits-person' = true
  const { reconciler, stop } = startRestingQuestionReconciler(
    db,
    async (taker) => workerAskNotices(runtime, taker),
    { chatRunning: async () => turn, ...reads }
  )
  onTestFinished(() => {
    stop()
    harness.cleanup()
  })

  const from = coordinator.address
  const reply = (id: string, body = 'Yes') =>
    harness.call('orchestration.reply', { from, id, body }, chat)
  const send = (dispatchId: string, type: 'handoff' | 'status' | 'question', threadId?: string) =>
    harness.call(
      'orchestration.send',
      { from, to: `dispatch:${dispatchId}`, type, threadId, subject: 'Waiting on owner' },
      chat
    )
  async function take(id: string) {
    turn = true
    db.inbox.markAsRead([id], { kind: 'session', sessionId: DOCS_CHAT })
    await Promise.resolve()
    await reconciler.settled()
  }
  async function endTurn(awaitsPerson = false) {
    turn = awaitsPerson && 'awaits-person'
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
    awaitsPerson: false,
    takesInput: true,
    working: false,
    succeeded: false,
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
    return db.runs.createRun({
      objective: 'Review',
      coordinatorHandle: handle,
      coordinatorPaneKey: paneKey
    })
  }
  async function takeAsk(run: ReturnType<typeof createRun>) {
    const task = db.tasks.createTask({ spec: 'Ship', runId: run.id })
    const askerHandle = `term_worker_${task.id}`
    const dispatch = createRootDispatch(db, task.id, askerHandle)
    const { message } = db.questions.createQuestion({
      runId: run.id,
      dispatchId: dispatch.id,
      askerHandle,
      question: 'Ship?'
    })
    db.inbox.markAsRead([message.id], { kind: 'terminal', handle })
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
  expect(db.questions.getQuestion(answered)?.told).toBeNull()
  await observe(true)
  db.questions.answerQuestion({
    messageId: answered,
    runId: run.id,
    consumerGeneration: run.consumer_generation,
    body: 'Yes'
  })
  await observe(false)
  expect(db.questions.getQuestion(answered)).toMatchObject({ status: 'answered', told: null })

  const unanswered = await takeAsk(run)
  expect(db.questions.getQuestion(unanswered)?.told).toBeNull()
  await observe(true)
  await observe(false)
  // First the coordinator is asked again; only the turn after that tells the worker.
  expect(db.inbox.getMessageById(`msg_reminder_${unanswered}`)).toBeDefined()
  expect(db.questions.getQuestion(unanswered)?.told).toBeNull()
  db.inbox.markAsRead([`msg_reminder_${unanswered}`], {
    kind: 'terminal',
    handle: 'term_coordinator'
  })
  await observe(true)
  await observe(false)
  expect(db.questions.getQuestion(unanswered)?.told).toBe('unanswered')
})

function askFrom(db: OrchestrationDb, runId: string) {
  const task = db.tasks.createTask({ spec: 'Ship', runId })
  const dispatch = createRootDispatch(db, task.id, WORKER)
  const { message } = db.questions.createQuestion({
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

  expect(db.runDeliveries.getUnreadRunMailbox(run.id).map((m) => m.id)).toContain(
    `msg_reminder_${id}`
  )
  expect(db.questions.getQuestion(id)).toMatchObject({ status: 'pending', told: null })
  expect(db.inbox.getAllMessagesForHandle(mailbox)).toEqual([])

  db.inbox.markAsRead([`msg_reminder_${id}`], readByCoordinator)
  await endTurn()

  expect(db.inbox.getAllMessagesForHandle(mailbox).map((m) => m.body)).toEqual([
    expect.stringContaining('Do not decide it yourself')
  ])
  // The notice doesn't turn the worker's waiting turn end into a stop report.
  expect(db.questions.awaitsAnswerToLatestQuestion(dispatchId)).toBe(true)

  await reply(id)
  expect(db.questions.getQuestion(id)).toMatchObject({ status: 'answered', answer_body: 'Yes' })
})

it('does not ask the coordinator twice across a restart', async () => {
  const { db, runtime, run, take, endTurn } = setupCoordinator(reachableChat)
  const { id } = askFrom(db, run.id)
  await take(id)
  await endTurn()
  db.inbox.markAsRead([`msg_reminder_${id}`], readByCoordinator)

  const restarted = startRestingQuestionReconciler(
    db,
    async (taker) => workerAskNotices(runtime, taker),
    reachableChat
  )
  onTestFinished(restarted.stop)
  await restarted.reconciler.settled()

  expect(db.questions.getQuestion(id)).toMatchObject({ status: 'pending', told: 'unanswered' })
})

it('tells the worker at once, without a reminder, when the coordinator cannot be woken', async () => {
  const { db, run, take, endTurn } = setupCoordinator()
  const { id, mailbox } = askFrom(db, run.id)
  await take(id)
  await endTurn()

  expect(db.inbox.getMessageById(`msg_reminder_${id}`)).toBeUndefined()
  expect(db.questions.getQuestion(id)).toMatchObject({ status: 'pending', told: 'unanswered' })
  expect(db.inbox.getAllMessagesForHandle(mailbox).map((m) => m.body)).toEqual([
    expect.stringContaining('Tell your owner')
  ])
})

it('ends a wait note only when the coordinator terminal closes', async () => {
  const { db, terminal, createRun, takeAsk, observe } = setupTerminalCoordinator()
  const run = createRun()
  await observe(true)
  const id = await takeAsk(run)
  const dispatchId = db.questions.getQuestion(id)!.dispatch_id
  db.messages.insertMessage({
    from: `run:${run.id}`,
    to: `dispatch:${dispatchId}`,
    subject: 'Asking the user',
    body: 'Wait.',
    threadId: id,
    runId: run.id
  })
  await observe(false)
  expect(db.questions.getQuestion(id)?.told).toBeNull()

  terminal.closed = true
  await observe(false)

  expect(db.questions.getQuestion(id)).toMatchObject({ status: 'pending', told: 'unanswered' })
})

it('answers the question when the coordinator replies to the reminder itself', async () => {
  const { db, run, take, endTurn, reply } = setupCoordinator(reachableChat)
  const { id } = askFrom(db, run.id)
  await take(id)
  await endTurn()

  await reply(`msg_reminder_${id}`)

  expect(db.questions.getQuestion(id)).toMatchObject({ status: 'answered', answer_body: 'Yes' })
})

it.each(['orca', 'orca-ide'] as const)(
  'names the holder terminal CLI (%s) in both commands of the reminder',
  async (cliCommand) => {
    const { db, runtime, createRun, takeAsk, observe } = setupTerminalCoordinator()
    vi.spyOn(runtime.parts.orchestration, 'getTerminalOrchestrationCliTarget').mockReturnValue({
      cliCommand,
      runsOnNativeWindows: false
    })
    const run = createRun()
    await observe(true)
    const id = await takeAsk(run)
    await observe(false)

    const body = db.inbox.getMessageById(`msg_reminder_${id}`)?.body
    expect(body).toContain(`Answer with: ${cliCommand} orchestration reply --id ${id}`)
    expect(body).toContain(`waiting with: ${cliCommand} orchestration send --to dispatch:`)
  }
)
