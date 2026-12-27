import { afterEach, expect, it, vi } from 'vitest'
import {
  createQueuedMessageTestRig,
  type QueuedMessageTestRig
} from './structured-agent-session-queued-message-rig.test-fixture'
import { HOST_TEST_SESSION as SESSION } from './structured-agent-session-host-test-data.test-fixture'
import { eventually } from './structured-agent-session-queued-message-rig-provider.test-fixture'

vi.mock(
  '../../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch-release',
  () => ({ isAgentSessionProviderSwitchReleased: () => true })
)

let rig: QueuedMessageTestRig | undefined
afterEach(async () => {
  await rig?.dispose()
  rig = undefined
})

const codexHome = { variable: 'CODEX_HOME', path: '/private-fixture/codex' } as const

it('keeps a claimed pick on the card a restart returns its send to', async () => {
  const resolveSwitchAccountHome = vi.fn(() => new Promise<typeof codexHome>(() => {}))
  rig = await createQueuedMessageTestRig({
    agent: 'claude',
    restartable: true,
    probeOwner: async () => ({ outcome: 'pid-absent' }),
    hostDeps: { isProviderSwitchReleased: () => true, resolveSwitchAccountHome }
  })
  const current = rig
  const running = await current.workingSend()
  const picked = current.send('On Codex', 'queue-if-active', {
    targetSelection: { agent: 'codex', options: { model: 'gpt-6.2-sol' } }
  })
  expect(await picked.result).toMatchObject({ ok: true })
  await current.settleAccepted(running, 'running')
  // Claimed, its account still resolving, when the host dies.
  await eventually(() => expect(resolveSwitchAccountHome).toHaveBeenCalled())
  await current.crashRestartHostFromDisk()

  await eventually(async () => {
    // The history read opens the restarted chat; its card is the original one, back to waiting.
    const page = await current.host.history({ sessionId: SESSION, direction: 'tail' })
    const id = page.ok ? page.page.queuedMessages?.[0]?.messageId : undefined
    const journal = current.host.collaboratorsForTests().sessions.get(SESSION)?.journal
    expect(id && (await journal?.queuedMessages.get(id))).toMatchObject({
      state: 'waiting',
      targetSelection: { agent: 'codex', options: { model: 'gpt-6.2-sol' } }
    })
  })
})

it('queues a guest’s reply without the cloud agent it names, so it never takes the chat back there', async () => {
  rig = await createQueuedMessageTestRig({
    agent: 'claude',
    hostDeps: { isProviderSwitchReleased: () => true }
  })
  const current = rig
  await current.workingSend()
  const reply = await current.send('Use the second option', 'queue-if-active', {
    targetSelection: { agent: 'claude-cloud' },
    withoutPick: true
  }).result
  expect(reply).toMatchObject({ ok: true })
  const page = await current.host.history({ sessionId: SESSION, direction: 'tail' })
  const id = page.ok ? page.page.queuedMessages![0]!.messageId : ''
  const card = await current.host
    .collaboratorsForTests()
    .sessions.get(SESSION)!
    .journal.queuedMessages.get(id)
  expect(card).toMatchObject({ state: 'waiting' })
  expect(card?.targetSelection).toBeUndefined()
})
