import { afterEach, expect, it, vi } from 'vitest'
import { acpStructuredAgentDefinition } from '../../../../acp/session/acp-structured-agent-definitions'
import { CLAUDE_STRUCTURED_AGENT } from '../../../../claude/structured/claude-structured-agent-definition'
import { CLOUD_CHAT_LAUNCH_SPECS } from '../../../../cloud-chat/launch/cloud-chat-launch-specs'
import { CloudStartError } from '../../../../cloud-chat/start-check/cloud-start-error'
import { structuredAgentsDeclaringNothing } from '../../providers/testing/structured-agent-session-adapter-router.test-fixture'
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
  vi.restoreAllMocks()
  await rig?.dispose()
  rig = undefined
})

const codexHome = { variable: 'CODEX_HOME', path: '/private-fixture/codex' } as const

it('never makes Stop wait on a pick resolving its account, and a late account stages nothing', async () => {
  let release: (home: typeof codexHome) => void = () => {}
  const resolving = new Promise<typeof codexHome>((resolve) => (release = resolve))
  const resolveSwitchAccountHome = vi.fn(() => resolving)
  rig = await createQueuedMessageTestRig({
    agent: 'claude',
    restartable: true,
    hostDeps: { isProviderSwitchReleased: () => true, resolveSwitchAccountHome }
  })
  const current = rig
  const running = await current.workingSend()
  const picked = current.send('On Codex', 'queue-if-active', {
    targetSelection: { agent: 'codex' }
  })
  expect(await picked.result).toMatchObject({ ok: true })
  await current.settleAccepted(running, 'running')
  await eventually(() => expect(resolveSwitchAccountHome).toHaveBeenCalled())

  // Stop answers while the account is still being read, and later sends no longer wait on it.
  expect(await current.stop()).toMatchObject({ ok: true })
  const before = current.dispatch.mock.calls.length
  const next = current.send('Still on Claude', undefined, { targetSelection: { agent: 'claude' } })
  expect(await next.result).toMatchObject({ ok: true })
  await eventually(() => expect(current.dispatch.mock.calls).toHaveLength(before + 1))
  release(codexHome)
  await Promise.resolve()
  expect(current.store.getRecord(SESSION)?.provider).toBe('claude')
})

const cloudHome = { variable: 'CLAUDE_CONFIG_DIR', path: '/private-fixture/claude-a' } as const
const localHome = { variable: 'CLAUDE_CONFIG_DIR', path: '/private-fixture/claude-b' } as const
const cloudRun = {
  account: { label: 'a', source: 'project' },
  accountKey: 'a'.repeat(64),
  source: 'github',
  commit: 'c0ffee'
} as const

it('saves the account of a cloud run before its first message, and drops it on the way back', async () => {
  const startCloudRun = vi
    .fn()
    .mockRejectedValueOnce(
      new CloudStartError({ code: 'cloud_account_not_connected', account: 'a' })
    )
    .mockResolvedValue({ accountChoice: 'a', accountHome: cloudHome, run: cloudRun })
  rig = await createQueuedMessageTestRig({
    agent: 'claude',
    restartable: true,
    hostDeps: {
      isProviderSwitchReleased: () => true,
      agents: structuredAgentsDeclaringNothing([
        CLAUDE_STRUCTURED_AGENT,
        acpStructuredAgentDefinition(
          CLOUD_CHAT_LAUNCH_SPECS.find(({ agent }) => agent === 'claude-cloud')!
        )
      ]),
      resolveSwitchAccountHome: async (agent, _record, _mode, account) =>
        agent === 'claude-cloud' && account === 'a' ? cloudHome : localHome,
      startCloudRun
    }
  })
  const current = rig
  const opened: unknown[] = []
  current.starts.mockImplementation(() => {
    const record = current.store.getRecord(SESSION)!
    opened.push([record.provider, record.accountChoice, record.accountHome, record.cloudRun])
  })
  const running = await current.workingSend()
  await current.settleAccepted(running, 'running')
  opened.length = 0
  const sendTo = async (agent: 'claude' | 'claude-cloud', text: string) => {
    const before = current.dispatch.mock.calls.length
    const fence = current.store.getConversation(SESSION)!.currentFence ?? 1
    const sent = current.send(text, undefined, { targetSelection: { agent }, fence })
    expect(await sent.result).toMatchObject({ ok: true })
    return { id: sent.id, before }
  }

  // Refused: nothing opens in the cloud, on this account or another.
  const refused = await sendTo('claude-cloud', 'Signed out')
  await eventually(async () =>
    expect(await current.submission(refused.id)).toMatchObject({
      dispatchState: 'rejected',
      rejection: { agentSwitch: { cause: 'noAccount' } }
    })
  )
  expect(current.store.getRecord(SESSION)?.cloudRun).toBeUndefined()
  expect(opened).toEqual([])

  const moved = await sendTo('claude-cloud', 'In the cloud')
  await eventually(() => expect(current.dispatch.mock.calls).toHaveLength(moved.before + 1))
  expect(opened).toEqual([['claude-cloud', 'a', cloudHome, cloudRun]])

  const brought = current.dispatch.mock.calls.at(-1)![0]
  await current.settleAccepted(brought.clientMessageId, 'cloud')
  const back = await sendTo('claude', 'Back here')
  await eventually(() => expect(current.dispatch.mock.calls).toHaveLength(back.before + 1))
  expect(opened.at(-1)).toEqual(['claude', undefined, localHome, undefined])
})
