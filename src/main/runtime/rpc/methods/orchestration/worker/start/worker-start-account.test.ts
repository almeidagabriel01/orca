import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatOrcaSessionAddress } from '#shared/agent-session/identity/orca-session-address'
import { testOrcaSessionId } from '#shared/agent-session/identity/orca-session-address-test-fixture'
import { refuse } from '#shared/agent-session/failures/agent-session-wire-refusals'
import { agentSessionConversationView } from '#shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import {
  agentSessionLeaseFixture,
  agentSessionRecordFixture
} from '#shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import type { StructuredAgentSessionHost } from '../../../../../../native-chat/agent-session-wire/host/structured-agent-session-host'
import { setStructuredAgentSessionHost } from '../../../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrchestrationSessionCaller } from '../../../../../orchestration/addressing/orchestration-caller-identity'
import '../../../../../orchestration/db/contract-constants'
import '../../../../../orchestration/db/messages/mailbox-routing-page'
import '../../../../../orchestration/db/dispatch-row-writer'
import '../../../../../orchestration/db/attempt-outcome-projection'
import { installClaudeProfileRouter } from '../../../../../../claude-accounts/profiles/routing/claude-profile-installed-router'
import type { ClaudeProfileRouter } from '../../../../../../claude-accounts/profiles/routing/claude-profile-router'
import { createWorkerReleaseFixture } from '../release/worker-release.test-fixture'
import { startWorker } from '../worker-start-method'
import { inheritedWorkerAccount, workerAccountNote } from './worker-start-account'
import { checkAgentLaunchModelPreferences } from '#shared/agent-launch/choices/agent-launch-model-preferences'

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
  /** Installs account routing, with the host's selection ('system' for none). */
  host?: string
  /** The default Claude account of the starter chat's project, and of the worker's. */
  chatProject?: string
  workerProject?: string
  provider?: 'claude' | 'codex'
  /** The account the chat's live process was launched on. */
  launched?: string
  /** Retry the first start's failed Dispatch, and report the retry. */
  retry?: true
}

const projectOn = (account: string | undefined) =>
  account ? { id: 'repo', agentLaunchDefaults: { agentAccounts: { claude: account } } } : undefined

/** Saved accounts are all signed in but `acc-out`. */
function installRouter(host: string): void {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test double, only the account reads are set.
  installClaudeProfileRouter({
    selectedProfile: () => (host === 'system' ? null : { accountId: host }),
    savedAccount: (id: string) => ({ id }),
    accountLogin: (id: string) => id !== 'acc-out',
    coveredBySystemDefault: () => false
  } as unknown as ClaudeProfileRouter)
}

async function start(scenario: Start) {
  const { db, runtime } = createWorkerReleaseFixture()
  const base = agentSessionRecordFixture(agentSessionLeaseFixture({ sessionId: SESSION }))
  const record = {
    ...base,
    provider: scenario.provider ?? ('claude' as const),
    location: { ...base.location, workspaceId: 'chat::worktree' },
    ...(scenario.choice ? { accountChoice: scenario.choice } : {}),
    ...(scenario.launched
      ? {
          launchedAccount: {
            accountId: scenario.launched,
            accountHome: base.accountHome,
            fence: 1,
            route: 'managed' as const
          }
        }
      : {})
  }
  if (scenario.host) {
    installRouter(scenario.host)
  }
  const workerProject = projectOn(scenario.workerProject)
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
  vi.spyOn(runtime.parts.host, 'requireStore').mockReturnValue({
    getSettings: () => ({ nativeChatProviders: { claude: true, antigravity: true } }),
    getRepo: (id: string) =>
      id === 'repo' ? workerProject : id === 'chat' ? projectOn(scenario.chatProject) : undefined
  } as never)
  if (workerProject) {
    vi.spyOn(runtime.parts.catalog, 'showTerminalWorkspaceLaunchScope').mockResolvedValue(
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: worker start reads only the project.
      { repo: workerProject } as never
    )
  }
  vi.spyOn(runtime.parts.chatHost, 'getStructuredAgentSessionCreateSupport').mockResolvedValue({
    supported: true
  })
  vi.spyOn(runtime.parts.chatHost, 'ensureStructuredAgentSessionHost').mockResolvedValue()
  vi.spyOn(runtime.parts.workers, 'getTerminalLaunch').mockReturnValue(
    scenario.terminalAgent
      ? // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test double, only the fields read here are set.
        { agent: scenario.terminalAgent as never, worktreeId: WORKSPACE }
      : null
  )
  vi.spyOn(runtime.parts.chatHost, 'resolveStructuredAgentSessionCreateIntent').mockImplementation(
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
    let receipt = await startWorker(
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
    if (scenario.retry) {
      receipt = await startWorker(
        {
          from: ADDRESS,
          task: receipt.taskId,
          retryOf: receipt.dispatchId,
          agent: 'claude',
          worktree: `id:${WORKSPACE}`
        },
        { runtime, orchestrationCaller: caller }
      )
    }
    return {
      receipt,
      warning: receipt.warning,
      chatAccount: create.mock.lastCall?.[1].options?.agentAccount,
      chats: create.mock.calls.length,
      terminalAgent: vi.mocked(runtime.parts.launches.createTerminal).mock.lastCall?.[1]
        ?.startupAgent
    }
  } finally {
    setStructuredAgentSessionHost(null)
    installClaudeProfileRouter(undefined)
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

const notFollowing = (runsOn: string, chat: string) =>
  `This start uses Claude account ${runsOn}, not this chat's account ${chat}: the worker does not follow the chat.`

describe('worker-start from a Claude chat', () => {
  it.each(['acc-chat', 'system'])(
    "starts a chat worker on the chat's account %s, above the project's and the host's",
    async (choice) => {
      const worker = await start({ choice, host: 'acc-host', workerProject: 'acc-project' })
      expect(worker.chatAccount).toBe(choice)
      expect(worker.warning ?? '').not.toContain('does not follow')
      // That worker's own starts follow it.
      expect((await start({ choice: worker.chatAccount, host: 'acc-host' })).chatAccount).toBe(
        choice
      )
    }
  )

  it("takes the chat project's default, which the chat runs on", async () => {
    const worker = await start({
      host: 'acc-host',
      chatProject: 'acc-chat',
      workerProject: 'acc-project'
    })
    expect(worker.chatAccount).toBe('acc-chat')
  })

  it('follows the host with a chat that follows it, past the worker project default', async () => {
    expect((await start({ host: 'acc-host', workerProject: 'acc-project' })).chatAccount).toBe(
      'acc-host'
    )
    // Nothing would move it, so the worker keeps following the host too.
    expect((await start({ host: 'acc-host' })).chatAccount).toBeUndefined()
  })

  it('takes the chosen account while the old process still runs', async () => {
    const worker = await start({ choice: 'acc-new', launched: 'acc-chat', host: 'system' })
    expect(worker.chatAccount).toBe('acc-new')
  })

  it("says when the request's own account is not the chat's", async () => {
    const other = await start({ choice: 'acc-chat', account: 'acc-new', host: 'system' })
    expect(other.chatAccount).toBe('acc-new')
    expect(other.warning).toContain(notFollowing('acc-new', 'acc-chat'))
    const same = await start({ choice: 'acc-chat', account: 'acc-chat', host: 'system' })
    expect(same.warning ?? '').not.toContain('does not follow')
  })

  it('leaves a terminal worker as before, and says when that is another account', async () => {
    const other = await start({ choice: 'acc-chat', host: 'system', surface: 'terminal' })
    expect(other.terminalAgent).toBe('claude')
    expect(other.warning).toContain(notFollowing('system', 'acc-chat'))
    const same = await start({ host: 'acc-host', surface: 'terminal' })
    expect(same.warning ?? '').not.toContain('does not follow')
  })

  it.each<[string, Start]>([
    ['another agent', { choice: 'acc-chat', agent: 'codex' }],
    ["another agent's chat", { choice: 'acc-chat', provider: 'codex' }],
    ['a signed-out account', { choice: 'acc-out' }],
    ['a plain terminal', { terminalAgent: 'claude' }]
  ])('changes nothing for %s', async (_case, scenario) => {
    const worker = await start({ host: 'system', ...scenario })
    expect(worker.chatAccount).toBeUndefined()
    expect(worker.warning ?? '').not.toContain('does not follow')
  })

  it('retries on the same account as before, and says when that is another one', async () => {
    const worker = await start({ choice: 'acc-chat', host: 'system', retry: true })
    expect(worker.chatAccount).toBeUndefined()
    expect(worker.warning).toContain(notFollowing('system', 'acc-chat'))
  })

  it("keeps a cloud worker on the project's own account", () => {
    const starter = { own: 'acc-chat', current: 'acc-chat', host: 'system' }
    expect(inheritedWorkerAccount(starter, projectOn('acc-project'), true)).toBeUndefined()
    expect(inheritedWorkerAccount(starter, undefined, true)).toBe('acc-chat')
    expect(workerAccountNote({ ...starter, host: 'system' }, undefined, 'acc-project')).toBe(
      notFollowing('acc-project', 'acc-chat')
    )
    // The router has no cloud of its own.
    const routed = { own: '9router', current: '9router', host: 'system' }
    expect(inheritedWorkerAccount(routed, undefined, true)).toBeUndefined()
  })
})

describe('worker-start from any other starter', () => {
  it.each([undefined, 'system', 'saved-account'])(
    'changes nothing without account routing, for choice %s',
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
