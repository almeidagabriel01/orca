import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatOrcaSessionAddress } from '../../../../../../../shared/agent-session/identity/orca-session-address'
import { testOrcaSessionId } from '../../../../../../../shared/agent-session/identity/orca-session-address-test-fixture'
import { refuse } from '../../../../../../../shared/agent-session/failures/agent-session-wire-refusals'
import { agentSessionConversationView } from '../../../../../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import {
  agentSessionLeaseFixture,
  agentSessionRecordFixture
} from '../../../../../../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import type { StructuredAgentSessionHost } from '../../../../../../native-chat/agent-session-wire/host/structured-agent-session-host'
import { setStructuredAgentSessionHost } from '../../../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrchestrationSessionCaller } from '../../../../../orchestration/addressing/orchestration-caller-identity'
import '../../../../../orchestration/db/contract-constants'
import '../../../../../orchestration/db/messages/mailbox-routing-page'
import '../../../../../orchestration/db/dispatch-row-writer'
import '../../../../../orchestration/db/attempt-outcome-projection'
import { createWorkerReleaseFixture } from '../release/worker-release.test-fixture'
import { startWorker } from '../worker-start-method'
import { checkAgentLaunchModelPreferences } from '../../../../../../../shared/agent-launch/choices/agent-launch-model-preferences'

const SESSION = testOrcaSessionId('4a1f6c2e-8b3d-4e7a-9c15-0d2b6e8f1a37')
const ADDRESS = formatOrcaSessionAddress(SESSION)
const WORKSPACE = 'repo::worktree'

type Start = {
  /** The starter chat's saved account choice. */
  choice?: string
  agent?: string
  account?: string
  surface?: 'terminal'
  model?: string
  /** A starter terminal launched as this agent, instead of a chat. */
  terminalAgent?: string
}

async function start(scenario: Start) {
  const { db, runtime } = createWorkerReleaseFixture()
  const record = {
    ...agentSessionRecordFixture(agentSessionLeaseFixture({ sessionId: SESSION })),
    provider: 'claude' as const,
    ...(scenario.choice ? { accountChoice: scenario.choice } : {})
  }
  const caller: OrchestrationSessionCaller = {
    address: ADDRESS,
    terminalHandle: null,
    paneKey: null,
    orcaSessionId: SESSION,
    sessionId: SESSION,
    workspaceId: WORKSPACE
  }
  const create = vi.fn<StructuredAgentSessionHost['create']>().mockResolvedValue({
    ok: false,
    refusal: refuse(
      'agent_session_operation_invalid',
      { reason: 'requestMalformed' },
      'Test stops at chat creation.'
    )
  })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the reads worker and chat seeding make.
  vi.spyOn(runtime, 'requireStore').mockReturnValue({
    getSettings: () => ({ nativeChatProviders: { claude: true, antigravity: true } }),
    getRepo: () => undefined
  } as never)
  vi.spyOn(runtime, 'getStructuredAgentSessionCreateSupport').mockResolvedValue({ supported: true })
  vi.spyOn(runtime, 'ensureStructuredAgentSessionHost').mockResolvedValue()
  vi.spyOn(runtime.parts.workers, 'getTerminalLaunch').mockReturnValue(
    scenario.terminalAgent
      ? // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test double, only the fields read here are set.
        { agent: scenario.terminalAgent as never, worktreeId: WORKSPACE }
      : null
  )
  vi.spyOn(runtime, 'resolveStructuredAgentSessionCreateIntent').mockImplementation(
    async ({ envelope, agent: provider }) => ({
      envelope: { ...envelope, expectedRuntimeFence: null, payloadFingerprint: '' },
      provider,
      agent: provider,
      runtimeKind: 'native',
      location: { ...record.location, workspaceId: WORKSPACE },
      accountHome: record.accountHome,
      options: {}
    })
  )
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test double, only the fields read here are set.
  setStructuredAgentSessionHost({
    create,
    captureAgentStartDestination: () => null,
    publishBackgroundTasks: () => {},
    reads: { childLaunchPermissionMode: () => undefined, currentWorkAtRest: async () => null },
    deps: {
      adapter: {},
      store: {
        getRecord: (id: string) => (id === SESSION ? record : null),
        getConversation: () => agentSessionConversationView(record),
        listConversations: () => [agentSessionConversationView(record)],
        getOperationRow: () => null
      },
      agents: { definition: () => ({ restingOptions: { acceptsKey: () => true } }) }
    }
  } as never)
  const fromTerminal = scenario.terminalAgent !== undefined
  try {
    const receipt = await startWorker(
      {
        from: fromTerminal ? 'term_coord' : ADDRESS,
        spec: 'Do work',
        agent: scenario.agent ?? 'claude',
        ...(scenario.account ? { account: scenario.account } : {}),
        ...(scenario.surface ? { surface: scenario.surface } : {}),
        ...(scenario.model ? { model: scenario.model } : {})
      },
      { runtime, ...(fromTerminal ? {} : { orchestrationCaller: caller }) }
    )
    return {
      receipt,
      chatAccount: create.mock.lastCall?.[1].options?.agentAccount,
      chats: create.mock.calls.length,
      terminalAgent: vi.mocked(runtime.parts.launches.createTerminal).mock.lastCall?.[1]
        ?.startupAgent
    }
  } finally {
    setStructuredAgentSessionHost(null)
    db.close()
    vi.restoreAllMocks()
  }
}

afterEach(() => vi.restoreAllMocks())

describe('worker-start from a 9router starter', () => {
  it('starts a Claude chat worker on the 9router, and so does that worker in turn', async () => {
    const child = await start({ choice: '9router' })
    expect(child.chatAccount).toBe('9router')
    expect((await start({ choice: child.chatAccount })).chatAccount).toBe('9router')
  })

  it('keeps the 9router when the worker names a model', async () => {
    const worker = await start({ choice: '9router', model: 'claude-opus-5-5' })
    expect(worker.chatAccount).toBe('9router')
  })

  it('launches a terminal worker as the 9router agent, with its model', async () => {
    const claude = await start({ choice: '9router', surface: 'terminal', model: 'claude-opus-5-5' })
    expect(claude.terminalAgent).toBe('nine-router')
    const codex = await start({ choice: '9router', agent: 'codex' })
    expect(codex.terminalAgent).toBe('nine-router-codex')
    expect(codex.chats).toBe(0)
  })

  it('inherits from a 9router terminal', async () => {
    expect((await start({ terminalAgent: 'nine-router' })).chatAccount).toBe('9router')
    expect((await start({ terminalAgent: 'nine-router-codex' })).chatAccount).toBe('9router')
  })

  it('leaves Antigravity alone', async () => {
    const worker = await start({ choice: '9router', agent: 'antigravity' })
    expect(worker.chats).toBe(1)
    expect(worker.chatAccount).toBeUndefined()
  })

  it("lets the request's own account win", async () => {
    expect((await start({ choice: '9router', account: 'system' })).chatAccount).toBe('system')
    const codex = await start({ choice: '9router', agent: 'codex', account: 'system' })
    expect(codex.terminalAgent).not.toBe('nine-router-codex')
  })

  it('refuses an account it cannot apply', async () => {
    await expect(start({ account: 'acc-1', agent: 'codex' })).rejects.toThrow('--agent claude')
    await expect(start({ account: 'not an id' })).rejects.toThrow('--account takes')
    const terminal = await start({ account: 'system', surface: 'terminal' })
    expect(terminal.receipt).toMatchObject({ state: 'failed' })
    expect(terminal.terminalAgent).toBeUndefined()
  })
})

describe('worker-start from any other starter', () => {
  it.each([undefined, 'system', 'saved-account'])(
    'changes nothing for choice %s',
    async (choice) => {
      const chat = await start({ choice })
      expect(chat.chats).toBe(1)
      expect(chat.chatAccount).toBeUndefined()
      expect((await start({ choice, surface: 'terminal' })).terminalAgent).toBe('claude')
    }
  )

  it('changes nothing for a plain terminal', async () => {
    expect((await start({ terminalAgent: 'claude' })).chatAccount).toBeUndefined()
  })
})

it('gives the 9router agents the model flags of the CLI they run', () => {
  const preferences = { model: 'claude-opus-5-5', effort: 'medium' }
  expect(checkAgentLaunchModelPreferences({ agent: 'nine-router', ...preferences })).toEqual(
    checkAgentLaunchModelPreferences({ agent: 'claude', ...preferences })
  )
})
