import { afterEach, describe, expect, it, vi } from 'vitest'
import { computeAgentSessionPayloadFingerprint } from '#shared/agent-session/lifecycle/operations/agent-session-mutation-envelope'
import {
  createQueuedMessageTestRig,
  QUEUED_RIG_CALLER,
  type QueuedMessageTestRig
} from './structured-agent-session-queued-message-rig.test-fixture'
import {
  HOST_TEST_SESSION as SESSION,
  hostTestOperationId
} from './structured-agent-session-host-test-data.test-fixture'
import { eventually } from './structured-agent-session-queued-message-rig-provider.test-fixture'
import { installChatAccountSpentReader } from '../../../../claude-accounts/selection/claude-chat-account-choice'
import { stageTarget } from './structured-agent-session-staged-target.test-fixture'

const gate = vi.hoisted(() => ({ released: true }))
vi.mock(
  '#shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch-release',
  () => ({ isAgentSessionProviderSwitchReleased: () => gate.released })
)

const claudeHome = { variable: 'CLAUDE_CONFIG_DIR', path: '/private-fixture/claude' } as const
const codexHome = { variable: 'CODEX_HOME', path: '/private-fixture/codex' } as const
const piHome = { variable: 'PI_CODING_AGENT_DIR', path: '/private-fixture/pi' } as const

let rig: QueuedMessageTestRig | undefined
afterEach(async () => {
  gate.released = true
  installChatAccountSpentReader(undefined)
  vi.restoreAllMocks()
  await rig?.dispose()
  rig = undefined
})

async function createRig(
  overrides: Parameters<typeof createQueuedMessageTestRig>[0] = {}
): Promise<QueuedMessageTestRig> {
  const { hostDeps, ...rest } = overrides
  rig = await createQueuedMessageTestRig({
    agent: 'claude',
    restartable: true,
    ...rest,
    hostDeps: {
      isProviderSwitchReleased: () => gate.released,
      resolveSwitchAccountHome: async (agent) =>
        agent === 'codex' ? codexHome : agent === 'pi' ? piHome : claudeHome,
      ...hostDeps
    }
  })
  return rig
}

function dispatchedText(call: Parameters<QueuedMessageTestRig['dispatch']>): string {
  return call[0].body.blocks
    .filter((block): block is { type: 'text'; text: string } => block.type === 'text')
    .map((block) => block.text)
    .join('\n')
}

function card(current: QueuedMessageTestRig, messageId: string) {
  return current.host
    .collaboratorsForTests()
    .sessions.get(SESSION)!
    .journal.queuedMessages.get(messageId)
}

describe('switching to an agent on a chosen account', () => {
  const chosenHome = { variable: 'CODEX_HOME', path: '/private-fixture/codex-chosen' } as const
  const pick = { agent: 'codex', accountChoice: 'account-b' } as const

  async function createAccountRig() {
    const saved = new Set(['account-b'])
    const owed = { task: false }
    const current = await createRig({
      hostDeps: {
        hasOpenDispatch: () => owed.task,
        launchAccountHome: async (record) => {
          if (record.accountChoice === undefined) {
            return record.provider === 'codex' ? codexHome : claudeHome
          }
          if (!saved.has(record.accountChoice)) {
            throw new Error('That account was removed.')
          }
          return record.provider === 'claude' ? claudeHome : chosenHome
        }
      }
    })
    return { current, saved, owed }
  }

  async function switchAccount(
    current: QueuedMessageTestRig,
    target: { agent: 'claude' | 'codex'; accountChoice: string }
  ): Promise<void> {
    expect(
      await current.host.conversationCommands.switchAgent(QUEUED_RIG_CALLER, {
        envelope: {
          sessionId: SESSION,
          clientOperationId: hostTestOperationId(),
          expectedRuntimeFence: current.store.getRecord(SESSION)!.lease.runtimeFence,
          payloadFingerprint: computeAgentSessionPayloadFingerprint({
            method: 'agentSession.switchAgent',
            sessionId: SESSION,
            fields: target
          })
        },
        target
      })
    ).toMatchObject({ ok: true })
  }

  type Pick = { agent: 'claude' | 'codex'; accountChoice?: string }

  async function queue(current: QueuedMessageTestRig, text: string, targetSelection: Pick) {
    const sent = current.send(text, 'queue-if-active', {
      fence: current.store.getConversation(SESSION)!.currentFence,
      targetSelection
    })
    expect(await sent.result).toMatchObject({ ok: true, value: { queued: {} } })
    return sent.id
  }

  /** Settles the running turn and returns the text and account the next message left on. */
  async function nextLeaves(current: QueuedMessageTestRig, running: string) {
    const before = current.dispatch.mock.calls.length
    await current.settleAccepted(running, `turn-${before}`)
    await eventually(() => expect(current.dispatch.mock.calls).toHaveLength(before + 1))
    const call = current.dispatch.mock.calls[before]!
    const record = current.store.getRecord(SESSION)
    return {
      id: call[0].clientMessageId,
      text: dispatchedText(call),
      runsOn: `${record?.provider}@${record?.accountChoice ?? 'host'}`
    }
  }

  async function workingOnAccountA() {
    const rigged = await createAccountRig()
    const { current, saved } = rigged
    saved.add('account-a')
    await current.settleAccepted(await current.workingSend(), 'first')
    const before = current.dispatch.mock.calls.length
    const target = { agent: 'codex', accountChoice: 'account-a' } as const
    await current.send('Start on A', undefined, { targetSelection: target }).result
    await eventually(() => expect(current.dispatch.mock.calls).toHaveLength(before + 1))
    return { ...rigged, running: current.dispatch.mock.calls[before]![0].clientMessageId }
  }

  it('sends each queued message on the account shown when it was queued', async () => {
    const { current, running } = await workingOnAccountA()
    await queue(current, 'To Claude', { agent: 'claude' })
    await queue(current, 'Back on A', { agent: 'codex' })

    const toClaude = await nextLeaves(current, running)
    expect(toClaude.runsOn).toBe('claude@host')
    const back = await nextLeaves(current, toClaude.id)
    expect(back.text).toContain('Back on A')
    expect(back.runsOn).toBe('codex@account-a')
  })

  it('moves the same agent between the accounts its queued messages were sent with', async () => {
    const { current, running } = await workingOnAccountA()
    await queue(current, 'On B', { agent: 'codex', accountChoice: 'account-b' })
    await queue(current, 'On the host', { agent: 'codex', accountChoice: 'host' })

    const onB = await nextLeaves(current, running)
    expect(onB.runsOn).toBe('codex@account-b')
    expect(onB.text).toContain('On B')
    expect((await nextLeaves(current, onB.id)).runsOn).toBe('codex@host')
  })

  it('takes waiting messages of this agent to an account the person switches to', async () => {
    const { current, saved } = await workingOnAccountA()
    saved.add('account-c')
    const same = await queue(current, 'Waiting', { agent: 'codex' })
    const other = await queue(current, 'For Claude', { agent: 'claude', accountChoice: 'system' })
    expect(await current.stop()).toMatchObject({ ok: true })

    await switchAccount(current, { agent: 'codex', accountChoice: 'account-b' })

    expect((await card(current, same))?.targetSelection?.accountChoice).toBe('account-b')
    expect((await card(current, other))?.targetSelection?.accountChoice).toBe('system')
    const before = current.dispatch.mock.calls.length
    expect(await current.sendNow(same)).toMatchObject({ ok: true })
    await eventually(() => expect(current.dispatch.mock.calls).toHaveLength(before + 1))
    expect(current.store.getRecord(SESSION)?.accountChoice).toBe('account-b')
  })

  it('takes waiting messages for an agent to the account the person moves the chat to', async () => {
    const { current, saved } = await createAccountRig()
    saved.add('account-a')
    await current.workingSend()
    const queued = await queue(current, 'For Codex', { agent: 'codex', accountChoice: 'account-a' })
    expect(await current.stop()).toMatchObject({ ok: true })

    await switchAccount(current, { agent: 'codex', accountChoice: 'account-b' })

    expect((await card(current, queued))?.targetSelection?.accountChoice).toBe('account-b')
  })

  it('lets mail past a message for another account while a worker task is open', async () => {
    const { current, owed, running } = await workingOnAccountA()
    const queued = await queue(current, 'On B', { agent: 'codex', accountChoice: 'account-b' })
    const mail = await current.send('The build passed', 'queue-if-active', {
      internal: true,
      from: { kind: 'agent', senders: [], orchestration: null }
    }).result
    if (!mail.ok || !('queued' in mail.value)) {
      throw new Error('expected the mail to queue behind the card')
    }
    const mailId = mail.value.queued.messageId
    owed.task = true
    await current.settleAccepted(running, 'on-a')
    // The open task may need this mail, so it goes past the card on the account the chat is on.
    await eventually(async () =>
      expect((await current.handoff(mailId))?.handedOverAt).toBeDefined()
    )
    expect(await card(current, queued)).toMatchObject({ state: 'waiting' })
    expect(current.store.getRecord(SESSION)?.accountChoice).toBe('account-a')
  })

  it.each([
    ['removed', "This Codex account isn't signed in."],
    ['at its limit', 'hit its usage limit']
  ])('returns a queued message whose account is %s', async (why, words) => {
    const { current, saved, running } = await workingOnAccountA()
    const queued = await queue(current, 'On B', { agent: 'codex', accountChoice: 'account-b' })
    const dispatched = current.dispatch.mock.calls.length
    if (why === 'removed') {
      saved.delete('account-b')
    } else {
      installChatAccountSpentReader((agent, id) => agent === 'codex' && id === 'account-b')
    }

    await current.settleAccepted(running, 'on-a')

    await eventually(async () =>
      expect(await card(current, queued)).toMatchObject({ state: 'returned' })
    )
    expect(JSON.stringify(await card(current, queued))).toContain(words)
    expect(current.store.getRecord(SESSION)?.accountChoice).toBe('account-a')
    expect(current.dispatch.mock.calls).toHaveLength(dispatched)
  })

  it('runs the new agent on the chosen account, never the host selection', async () => {
    const { current } = await createAccountRig()
    const first = await current.workingSend()
    await current.settleAccepted(first, 'first')

    expect(
      await current.send('Continue', undefined, { targetSelection: pick }).result
    ).toMatchObject({ ok: true })

    await eventually(() => expect(current.store.getRecord(SESSION)?.provider).toBe('codex'))
    expect(current.store.getRecord(SESSION)).toMatchObject({
      accountChoice: 'account-b',
      accountHome: chosenHome
    })
  })

  it('keeps the staged account for a message that did not come from the composer', async () => {
    const { current } = await createAccountRig()
    const first = await current.workingSend()
    await current.settleAccepted(first, 'first')
    expect(await stageTarget(current, pick)).toMatchObject({ ok: true })

    expect(await current.send('Wake').result).toMatchObject({ ok: true })

    await eventually(() => expect(current.store.getRecord(SESSION)?.provider).toBe('codex'))
    expect(current.store.getRecord(SESSION)?.accountChoice).toBe('account-b')
  })

  it('keeps the staged account when a client that cannot show it picks a model or sends', async () => {
    const { current } = await createAccountRig()
    const first = await current.workingSend()
    await current.settleAccepted(first, 'first')
    expect(await stageTarget(current, pick)).toMatchObject({ ok: true })
    expect(await stageTarget(current, { agent: 'codex' })).toMatchObject({ ok: true })
    expect(current.store.getRecord(SESSION)?.stagedTargetSelection?.accountChoice).toBe('account-b')

    expect(
      await current.send('Continue', undefined, { targetSelection: { agent: 'codex' } }).result
    ).toMatchObject({ ok: true })

    await eventually(() => expect(current.store.getRecord(SESSION)?.provider).toBe('codex'))
    expect(current.store.getRecord(SESSION)?.accountChoice).toBe('account-b')
  })

  it('leaves 9router for another agent in one step, on the model picked with it', async () => {
    const { current, saved } = await createAccountRig()
    saved.add('9router')
    const first = await current.workingSend()
    await current.settleAccepted(first, 'first')
    await switchAccount(current, { agent: 'claude', accountChoice: '9router' })
    expect(current.store.getRecord(SESSION)?.accountChoice).toBe('9router')

    expect(
      await current.send('Continue', undefined, {
        targetSelection: { agent: 'codex', options: { model: 'gpt-6' } }
      }).result
    ).toMatchObject({ ok: true })

    await eventually(() => expect(current.store.getRecord(SESSION)?.provider).toBe('codex'))
    expect(current.store.getRecord(SESSION)).toMatchObject({
      accountHome: codexHome,
      options: { model: 'gpt-6' }
    })
    expect(current.store.getRecord(SESSION)?.accountChoice).toBeUndefined()
  })

  it('refuses an account this host cannot run and leaves the chat as it was', async () => {
    const { current } = await createAccountRig()
    const first = await current.workingSend()
    await current.settleAccepted(first, 'first')
    const dispatched = current.dispatch.mock.calls.length
    const missing = { agent: 'codex', accountChoice: 'account-x' } as const

    expect(await stageTarget(current, missing)).toMatchObject({ ok: false })
    expect(
      await current.send('Continue', undefined, { targetSelection: missing }).result
    ).toMatchObject({ ok: false, refusal: { message: 'That account was removed.' } })

    expect(current.store.getRecord(SESSION)).toMatchObject({ provider: 'claude' })
    expect(current.store.getRecord(SESSION)?.stagedTargetSelection).toBeUndefined()
    expect(current.dispatch.mock.calls).toHaveLength(dispatched)
  })

  it('returns a queued message when its account is removed while the chat works', async () => {
    const { current, saved } = await createAccountRig()
    const running = await current.workingSend()
    const queued = current.send('Continue', 'queue-if-active', { targetSelection: pick })
    expect(await queued.result).toMatchObject({ ok: true })
    const dispatched = current.dispatch.mock.calls.length
    saved.clear()

    await current.settleAccepted(running, 'first')

    await eventually(async () =>
      expect(await card(current, queued.id)).toMatchObject({ state: 'returned' })
    )
    expect(current.store.getRecord(SESSION)?.provider).toBe('claude')
    expect(current.dispatch.mock.calls).toHaveLength(dispatched)
  })
})
