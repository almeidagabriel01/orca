import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import { createRootDispatch } from '../../../../orchestration/db/root-dispatch-test-fixture'
import { retireCoordinatorChatRuns } from '../../../../orchestration/db/runs/retired-coordinator-runs'
import { handOverCoordinatorChatRuns } from '../../../../orchestration/db/runs/run-coordinator-handover'
import { startRestingQuestionReconciler } from '../../../../orchestration/mailbox/questions/question-reconciler.test-fixture'
import { createOrchestrationRpcHarness } from '../rpc-test-harness'
import { caller, DOCS_CHAT, RANGER_CHAT, WORKER } from './bot-recipient.test-fixture'
import { workerAskNotices } from './worker-ask-notices'
import { importFederatedControlMessage } from '../../../../orchestration/legacy-remote/federation-control-message'
import type { OrchestrationDb } from '../../../../orchestration/db/orchestration-db'
import type { QuestionPartyReads } from '../../../../orchestration/mailbox/questions/question-party-facts'
import { setStructuredAgentSessionHost } from '../../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import {
  HOST_TEST_NOW,
  HOST_TEST_THREAD
} from '../../../../../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { createQueuedMessageTestRig } from '../../../../../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import { AGENT_JOURNAL_THREAD_SCOPE } from '#shared/agent-session/journal/agent-session-journal-types'
import { agentJournalSubmissionKey } from '#shared/agent-session/journal/agent-session-journal-item-key'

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

type Hold = 'threaded' | 'unthreaded' | 'question' | 'prompt' | 'none'

function setup() {
  const { db, runtime, run, harness, reconciler, send, take, endTurn, reply } = setupCoordinator()
  const worker = caller(WORKER)
  const task = db.tasks.createTask({ spec: 'Ship', runId: run.id })
  const dispatch = createRootDispatch(db, task.id, worker.address)
  async function ask(hold: Hold, wait = true) {
    const answer = harness.call(
      'orchestration.ask',
      { from: worker.address, question: 'Ship?', wait, timeoutMs: 1000 },
      { runtime, orchestrationCaller: worker }
    )
    const id = db.runDeliveries.getUnreadRunMailbox(run.id)[0]!.id
    await take(id)
    if (hold !== 'none' && hold !== 'prompt') {
      const type = hold === 'question' ? 'question' : 'handoff'
      await send(dispatch.id, type, hold === 'unthreaded' ? undefined : id)
    }
    await endTurn(hold === 'prompt')
    return { id, answer }
  }
  const workerReply = (id: string) =>
    harness.call(
      'orchestration.reply',
      { from: worker.address, id, body: 'I lean to A' },
      { runtime, orchestrationCaller: worker }
    )
  return { db, run, reconciler, ask, reply, send, dispatch, workerReply }
}

it('keeps ask --wait open for a threaded hold until the reply, but not for the next ask', async () => {
  const { ask, reply } = setup()
  const first = await ask('threaded')
  await reply(first.id)
  await expect(first.answer).resolves.toMatchObject({ answer: 'Yes', timedOut: false })

  const next = await ask('none')
  await expect(next.answer).resolves.toMatchObject({ told: 'unanswered', timedOut: false })
})

it('keeps a worker question open after a blank reply and delivers the first real answer intact', async () => {
  const { ask, reply, db } = setup()
  const { id, answer } = await ask('threaded')
  await expect(reply(id, ' \t\n')).rejects.toThrow('Missing --body')
  expect(db.questions.getQuestion(id)).toMatchObject({ status: 'pending', answer_message_id: null })
  await reply(id, '  Yes  ')
  await expect(answer).resolves.toMatchObject({ answer: '  Yes  ', timedOut: false })
})

it('releases a held wait when the coordinator is retired', async () => {
  const { db, reconciler, ask } = setup()
  const held = await ask('threaded')
  expect(db.questions.getQuestion(held.id)?.told).toBeNull()
  retireCoordinatorChatRuns(db, DOCS_CHAT)
  await Promise.resolve()
  await reconciler.settled()
  await expect(held.answer).resolves.toMatchObject({ told: 'unanswered', timedOut: false })
})

const NEXT_CHAT = caller(RANGER_CHAT).orcaSessionId

const REBINDS: [string, (db: OrchestrationDb, runId: string) => void][] = [
  [
    'handed over to another chat',
    (db: OrchestrationDb) =>
      handOverCoordinatorChatRuns(db, caller(DOCS_CHAT).orcaSessionId, NEXT_CHAT)
  ],
  [
    'rebound by run-use',
    (db: OrchestrationDb, runId: string) =>
      db.runBindings.bindRun({
        runId,
        coordinatorHandle: null,
        coordinatorPaneKey: null,
        coordinatorOrcaSessionId: NEXT_CHAT
      })
  ]
]

const HOLDS: Hold[] = ['threaded', 'prompt']

it.each(HOLDS.flatMap((hold) => REBINDS.map(([how, rebind]) => ({ hold, how, rebind }))))(
  'releases a $hold hold when its Run is $how',
  async ({ hold, rebind }) => {
    const { db, run, reconciler, ask } = setup()
    const held = await ask(hold)
    expect(db.questions.getQuestion(held.id)?.told).toBeNull()
    rebind(db, run.id)
    await Promise.resolve()
    await reconciler.settled()
    await expect(held.answer).resolves.toMatchObject({ told: 'unanswered', timedOut: false })
  }
)

it("rests a worker on its ask through its coordinator's hold, until other mail reaches it", async () => {
  const { db, ask, send, dispatch } = setup()
  const { id } = await ask('threaded', false)
  expect(db.inbox.getAllMessages(`dispatch:${dispatch.id}`)).toHaveLength(1)
  expect(db.questions.awaitsAnswerToLatestQuestion(dispatch.id)).toBe(true)
  await send(dispatch.id, 'question', id)
  expect(db.questions.awaitsAnswerToLatestQuestion(dispatch.id)).toBe(false)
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

it("ends a worker's rest on its ask once its coordinator replies further down the thread", async () => {
  const { db, run, ask, reply, dispatch, workerReply } = setup()
  await ask('threaded', false)
  await workerReply(db.inbox.getAllMessages(`dispatch:${dispatch.id}`)[0]!.id)
  expect(db.questions.awaitsAnswerToLatestQuestion(dispatch.id)).toBe(true)
  await reply(db.runDeliveries.getUnreadRunMailbox(run.id)[0]!.id, 'Go with A')
  expect(db.questions.awaitsAnswerToLatestQuestion(dispatch.id)).toBe(false)
})

it("keeps a worker resting on its ask after Orca's notice", async () => {
  const { db, ask, dispatch } = setup()
  await ask('none', false)
  expect(db.questions.awaitsAnswerToLatestQuestion(dispatch.id)).toBe(true)
})

it("rests a paired worker on its ask through its coordinator's hold, but not Orca's notice", () => {
  const harness = createOrchestrationRpcHarness()
  const { db } = harness.setup(false)
  onTestFinished(() => harness.cleanup())
  const dispatchId = 'ctx_paired'
  db.remoteAttachments.createRemoteDispatchAttachment({
    runId: 'run_home',
    dispatchId,
    taskId: 'task_paired',
    homePeerFingerprint: 'home',
    protocolVersion: 5,
    runtimeEpoch: 'epoch',
    mutationReceipt: {
      callerFingerprint: 'home',
      requestId: 'attach',
      method: 'orchestration.federationAttachStart',
      payloadHash: 'hash'
    }
  })
  db.relayQueue.enqueueFederationRelay({
    dispatchId,
    direction: 'to_home',
    kind: 'question',
    payload: '{}',
    messageId: 'msg_asked',
    remoteQuestion: true
  })
  db.db.prepare("UPDATE remote_questions SET created_at = '2020-01-01 00:00:00'").run()
  const receive = (from: string) =>
    importFederatedControlMessage(db, {
      dispatchId,
      messageId: `msg_${from}`,
      payload: JSON.stringify({
        from,
        subject: 'Re: Question',
        body: '',
        type: 'status',
        threadId: 'msg_asked'
      })
    })
  receive('term_coord')
  expect(db.questions.awaitsAnswerToLatestQuestion(dispatchId)).toBe(true)
  receive('run:run_home')
  expect(db.questions.awaitsAnswerToLatestQuestion(dispatchId)).toBe(false)
})

it.each([
  { prompted: false, end: 'exits' },
  { prompted: true, end: 'exits' },
  { prompted: true, end: 'loses its Run' }
])(
  'holds an ask while its terminal coordinator asks a person (prompt first: $prompted), until it $end',
  async ({ prompted, end }) => {
    const harness = createOrchestrationRpcHarness()
    const { db, runtime, activeRunId: runId = '' } = harness.setup()
    const working = {
      ptyId: 'pty_coord',
      paneKeys: [harness.coordinatorPaneKey],
      asking: false,
      awaitsPerson: false,
      takesInput: true,
      working: true
    }
    const prompt = { ...working, awaitsPerson: true, takesInput: false, working: false }
    let terminal: ReturnType<QuestionPartyReads['terminal']> = prompted ? prompt : working
    const { reconciler, stop } = startRestingQuestionReconciler(
      db,
      async (taker) => workerAskNotices(runtime, taker),
      { terminal: () => terminal }
    )
    onTestFinished(() => {
      stop()
      harness.cleanup()
    })
    const task = db.tasks.createTask({ spec: 'Ship', runId })
    const { message } = db.questions.createQuestion({
      runId,
      dispatchId: createRootDispatch(db, task.id, 'term_worker').id,
      askerHandle: 'term_worker',
      question: 'Ship?'
    })
    db.inbox.markAsRead([message.id], { kind: 'terminal', handle: 'term_coord' })
    await Promise.resolve()
    await reconciler.settled()

    terminal = prompt
    reconciler.terminalChanged('terminal:term_coord', false)
    await reconciler.settled()
    expect(db.questions.getQuestion(message.id)?.told).toBeNull()

    if (end === 'exits') {
      // Its exit names only the pty: the handle no longer resolves.
      terminal = null
      reconciler.ptyChanged('pty_coord')
    } else {
      db.runBindings.bindRun({
        runId,
        coordinatorHandle: null,
        coordinatorPaneKey: null,
        coordinatorOrcaSessionId: NEXT_CHAT
      })
      await Promise.resolve()
    }
    await reconciler.settled()
    expect(db.questions.getQuestion(message.id)?.told).toBe('unanswered')
  }
)

it("asks the chat whose mail started a finished worker's turn once no one reads its Run", async () => {
  const harness = createOrchestrationRpcHarness()
  const { db, runtime } = harness.setup(false)
  const worker = caller(WORKER)
  const chat = caller(DOCS_CHAT)
  const rig = await createQueuedMessageTestRig({ sessionId: worker.sessionId })
  setStructuredAgentSessionHost(rig.host)
  onTestFinished(async () => {
    setStructuredAgentSessionHost(null)
    await rig.dispose()
    harness.cleanup()
  })
  vi.spyOn(runtime.parts.chatHost, 'ensureStructuredAgentSessionHost').mockResolvedValue(undefined)
  vi.spyOn(
    runtime.parts.mail.orchestrationStructuredMailboxPointerDelivery,
    'receiving'
  ).mockImplementation((mailbox) => (mailbox === chat.address ? DOCS_CHAT : null))
  const run = db.runs.createRun({
    objective: 'Review',
    coordinatorHandle: null,
    coordinatorPaneKey: null
  })
  const task = db.tasks.createTask({ spec: 'Ship', runId: run.id })
  const { id: dispatchId } = createRootDispatch(db, task.id, worker.address)
  // A real host, so handing a prompt to the agent moves it past where it was sent.
  const turn = async (id: string, state: 'running' | 'completed') => {
    await rig.settleAccepted(id, id)
    await rig.journal(worker.sessionId).appendItem(
      { provider: 'codex', threadId: HOST_TEST_THREAD, turnId: `turn-of-${id}`, ordinal: 0 },
      {
        kind: 'turn',
        turnId: `turn-of-${id}`,
        startedAt: HOST_TEST_NOW,
        userItemId: agentJournalSubmissionKey(id),
        ...(state === 'running' ? { state } : { state, completedAt: HOST_TEST_NOW })
      },
      {
        fence: rig.store.requireWritableRecord(worker.sessionId).lease.runtimeFence,
        turnScope: AGENT_JOURNAL_THREAD_SCOPE
      }
    )
  }
  await turn(await rig.workingSend(), 'completed')
  const report = { taskId: task.id, dispatchId, outcome: 'succeeded', result: 'done' } as const
  db.workerReports.settleWorkerReport(report)
  const messages = [{ messageId: 'msg_1', runId: run.id, from: chat.address }]
  const mail = {
    message: 'mail-notice',
    mailbox: worker.address,
    dispatchId: null,
    messages
  } as const
  const from = { kind: 'agent', senders: [], orchestration: mail } as const
  await turn(await rig.workingSend({ internal: true, from }), 'running')

  const answer = harness.call(
    'orchestration.ask',
    { from: worker.address, question: 'Slot A or B?', timeoutMs: 5000 },
    { runtime, orchestrationCaller: worker }
  )
  const asked = () => db.inbox.getUnreadMessages(chat.address)
  await vi.waitFor(() => expect(asked()).toHaveLength(1))
  await harness.call(
    'orchestration.reply',
    { id: asked()[0]!.id, body: 'Slot B' },
    { runtime, orchestrationCaller: chat }
  )
  await expect(answer).resolves.toMatchObject({ answer: 'Slot B' })
})
