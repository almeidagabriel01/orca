import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { accountIdentityKey, type AccountNames } from '#shared/agent-accounts/account-names'
import type { AgentSessionRecord } from '#shared/agent-session/lifecycle/agent-session-record'
import { decodePersistedAgentSessionRecord } from '#shared/agent-session/lifecycle/records/agent-session-record-stored-form'
import { resolveAcpLaunchInvocation } from '../../acp/launch/acp-structured-launch-resolution'
import { installClaudeProfileRouter } from '../../claude-accounts/profiles/routing/claude-profile-installed-router'
import {
  ClaudeProfileRouter,
  type ClaudeProfileRouterSettings
} from '../../claude-accounts/profiles/routing/claude-profile-router'
import { installChatAccountSpentReader } from '../../claude-accounts/selection/claude-chat-account-choice'
import { reserveRequestFor } from '../../native-chat/agent-session-wire/acquisition/structured-agent-session-attach'
import { resolveProviderChildEnv } from '../../provider-process/provider-process-launch'
import { foundAgentSessionRecord } from '../../runtime/agent-session/records/agent-session-record-founding'
import { prepareStructuredAgentSessionCreateForWorktree } from '../../runtime/rpc/methods/structured-sessions/creation/structured-agent-session-create'
import { StructuredAgentAccountHomes } from '../../runtime/session-tabs/chat/structured-session-account-home'
import { CLOUD_CHAT_VENDORS } from '../bridge/cloud-chat-bridge-vendors'
import { withCloudChatBridge } from '../launch/cloud-chat-bridge-launch'
import { CLOUD_CHAT_LAUNCH_SPECS } from '../launch/cloud-chat-launch-specs'
import { claudeCloudConfigDir } from '../launch/claude-cloud-config-dir'
import { cloudAccountWords } from './cloud-account-words'
import { cloudAccountKey } from './cloud-account-key'
import { cloudRunAccountProblem } from './cloud-run-account-problem'

// The code of a run is another check's business.
vi.mock('./cloud-start-source', () => ({
  cloudStartSource: async () => ({ ok: true, source: { source: 'github', commit: 'c0ffee' } })
}))

let home: string

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'orca-cloud-account-'))
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
  vi.stubEnv('CLAUDE_CONFIG_DIR', undefined)
})

afterEach(() => {
  installClaudeProfileRouter(undefined)
  installChatAccountSpentReader(undefined)
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

function signIn(dir: string, email: string): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, '.claude.json'),
    JSON.stringify({ oauthAccount: { emailAddress: email, organizationUuid: 'org' } })
  )
}

const keyOf = (email: string) => cloudAccountKey({ email, organizationUuid: 'org' })!

it('lets only the login a run started on touch it', async () => {
  const work = join(home, 'work')
  signIn(home, 'default@example.test')
  signIn(work, 'a@example.test')
  const check = (dir: string | undefined, email: string) =>
    cloudRunAccountProblem(dir, keyOf(email))

  expect(await check(work, 'a@example.test')).toBeNull()
  expect(await check(undefined, 'default@example.test')).toBeNull()
  expect(await check(undefined, 'a@example.test')).toBe('cloud_account_changed')
  signIn(work, 'b@example.test')
  expect(await check(work, 'a@example.test')).toBe('cloud_account_changed')
  writeFileSync(join(work, '.claude.json'), '{ "oauthAccount": ')
  expect(await check(work, 'a@example.test')).toBe('cloud_account_not_connected')
  rmSync(work, { recursive: true })
  expect(await check(work, 'a@example.test')).toBe('cloud_account_not_connected')
})

const saved = (id: string) => ({
  id,
  email: `${id}@example.test`,
  organizationUuid: 'org',
  authMethod: 'subscription-oauth' as const,
  managedAuthPath: '/unused',
  managedAuthRuntime: 'host' as const,
  createdAt: 0,
  updatedAt: 0,
  lastAuthenticatedAt: 0
})

/** Accounts `a` and `b` and the computer's own login; the project defaults to `projectAccount`. */
function setup(projectAccount: string | undefined, activeAccount: string | null) {
  const settings: ClaudeProfileRouterSettings & {
    agentWorkspaceTrustEnabled: boolean
    accountNames?: AccountNames
  } = {
    claudeManagedAccounts: [saved('a'), saved('b')],
    activeClaudeManagedAccountId: activeAccount,
    activeClaudeManagedAccountIdsByRuntime: undefined,
    agentStatusHooksEnabled: false,
    disabledTuiAgents: [],
    agentWorkspaceTrustEnabled: false
  }
  /** What a new run of Orca builds again from the saved settings. */
  const start = (env: NodeJS.ProcessEnv = {}) => {
    const router = new ClaudeProfileRouter({
      getSettings: () => settings,
      dataRoot: join(home, 'orca'),
      userHome: home,
      env
    })
    installClaudeProfileRouter(router)
    return router
  }
  const router = start()
  signIn(home, 'default@example.test')
  signIn(router.accountHome('a'), 'a@example.test')
  signIn(router.accountHome('b'), 'b@example.test')

  const requireStore = () => ({ getSettings: () => settings })
  const structuredAccountHomes = new StructuredAgentAccountHomes({
    getAccounts: () => ({
      getClaudeConfigDirectory: () => null,
      prepareHostAgentLaunch: async () => undefined
    }),
    getCodexLaunchPreparer: () => null,
    getCodexLaunchHomeReader: () => null,
    requireStore,
    launchEnv: () => ({}),
    resolveWorktreePath: async () => home
  } as never)
  const location = {
    executionHostId: 'local',
    wslDistro: null,
    workspaceId: 'p::/work/p',
    workspaceKind: 'git-worktree'
  } as const
  const repo = {
    id: 'p',
    agentLaunchDefaults: projectAccount ? { agentAccounts: { claude: projectAccount } } : undefined
  }
  const runtime = {
    showRepo: async () => repo,
    parts: {
      host: { requireStore },
      chatHost: {
        env: {},
        structuredAccountHomes,
        // Reads its owner, as the real one does: called loose, it throws.
        structuredAgentLaunchEnv() {
          return this.env
        },
        structuredSessionLocations: { repoOf: async () => repo },
        resolveStructuredAgentSessionCreateIntent: async (input: { accountChoice?: string }) => ({
          location,
          provider: 'claude-cloud',
          agent: 'claude-cloud',
          runtimeKind: 'native',
          accountHome: await structuredAccountHomes.resolverFor(
            'claude-cloud',
            'p',
            'launch',
            home
          )!({ launchEnv: {}, location }, undefined, input.accountChoice)
        })
      }
    }
  }
  let forked: AgentSessionRecord | undefined
  const host = {
    deps: {
      store: {
        getRecord: (id: string) => (id === 'source' ? forked : null),
        getOperationRow: () => null
      },
      agents: { definition: () => null }
    }
  }

  /** Creates a cloud chat as a person or a worker does, up to the record it is first saved with. */
  const create = async (
    account?: string,
    source?: AgentSessionRecord
  ): Promise<AgentSessionRecord> => {
    forked = source
    const prepared = await prepareStructuredAgentSessionCreateForWorktree({
      runtime: runtime as never,
      ensureHost: async () => host as never,
      envelope: {
        sessionId: 's1',
        clientOperationId: 'op',
        expectedRuntimeFence: null,
        payloadFingerprint: 'print'
      },
      worktree: 'id:p::/work/p',
      agent: 'claude-cloud',
      caller: { callerKey: 'person' } as never,
      atRest: true,
      ...(source ? { forkFrom: { sessionId: 'source', throughItemId: 'item' } } : {}),
      ...(account ? { options: { agentAccount: account } } : {})
    })
    const request = reserveRequestFor({
      sessionId: 's1',
      params: prepared.attachParams,
      authority: { spawnToken: '', claimKeyId: 'k', handoffOperationId: null, probe: {} as never },
      callerKey: 'person',
      fingerprint: 'print',
      now: 1
    })
    return foundAgentSessionRecord(request, { claimKeyId: 'k', now: 1 })
  }
  return { settings, router, start, create }
}

function restarted(record: AgentSessionRecord): AgentSessionRecord {
  const stored: AgentSessionRecord = JSON.parse(JSON.stringify(record))
  return decodePersistedAgentSessionRecord(stored).record
}

/** Sends a message as the chat's bridge does, to a fake `claude`: the login that CLI ran on. */
async function runClaude(
  record: AgentSessionRecord,
  projectEnv: Record<string, string> = {}
): Promise<string> {
  const bin = join(home, 'bin')
  mkdirSync(bin, { recursive: true })
  const claude = join(bin, 'claude')
  writeFileSync(
    claude,
    `#!/bin/sh\ncp "\${CLAUDE_CONFIG_DIR:-$HOME}/.claude.json" '${join(home, 'login')}'\necho '{"ok":true,"session_id":"session_TEST12345678"}'\n`
  )
  chmodSync(claude, 0o755)
  const spec = CLOUD_CHAT_LAUNCH_SPECS.find(({ agent }) => agent === 'claude-cloud')!
  const open = withCloudChatBridge(
    async (basis: { record: AgentSessionRecord }) => {
      const { env, envToDelete } = await resolveAcpLaunchInvocation(
        spec,
        basis.record.accountHome,
        {
          resolveEnvironment: async () => ({
            HOME: home,
            PATH: [bin, process.env.PATH].join(delimiter),
            ...(process.env.CLAUDE_CONFIG_DIR
              ? { CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR }
              : {}),
            ...projectEnv
          }),
          resolveWorkingDirectory: async () => home,
          homePath: home,
          dataDirectory: ''
        }
      )
      return { env, envToDelete, launch: { command: claude, prefixArgs: [], args: [] } }
    },
    'claude-cloud',
    home
  )
  const { env, envToDelete, launch } = await open({ record })
  expect(launch.args.join(' ')).not.toContain(record.cloudRun?.accountKey)
  const childEnv = resolveProviderChildEnv({ env, envToDelete }, process.env)
  expect(childEnv).not.toHaveProperty('CLAUDE_SECURESTORAGE_CONFIG_DIR')
  expect(childEnv.ORCA_CLOUD_ACCOUNT_KEY).toBe(record.cloudRun?.accountKey)
  rmSync(join(home, 'login'), { force: true })
  let problem: string | undefined
  const turn = CLOUD_CHAT_VENDORS['claude-cloud'](
    { command: claude, prefixArgs: [], env: childEnv, cwd: home, startSourcePath: join(home, 's') },
    home
  )({
    threadId: 'session_TEST12345678',
    readTo: null,
    unsettled: false,
    text: 'go on',
    onThread: () => {},
    // Sending is enough: a read asks the same way, and waits first.
    onSent: () => turn.stop(),
    onIdle: () => {},
    onRead: () => {},
    onStatus: (facts) => (problem = facts.accountProblem ?? problem),
    onMessage: () => {},
    onTool: () => {}
  })
  await turn.ended.catch((error) => {
    // The CLI must not even run on another login.
    expect(existsSync(join(home, 'login'))).toBe(false)
    throw problem ? new Error(problem) : error
  })
  return JSON.parse(readFileSync(join(home, 'login'), 'utf8')).oauthAccount.emailAddress
}

/** What bringing the result back asks, outside the bridge. */
const bringBackProblem = (record: AgentSessionRecord) =>
  cloudRunAccountProblem(
    claudeCloudConfigDir((record.accountHome as { path: string }).path),
    record.cloudRun!.accountKey
  )

// The fake CLI is a shell script, and cloud chats do not run on Windows.
describe.skipIf(process.platform === 'win32')('the account of a cloud chat', () => {
  it('stays the project’s through account switches and restarts', async () => {
    const orca = setup('a', 'b')
    const record = await orca.create()
    expect(record).toMatchObject({
      accountChoice: 'a',
      accountHome: { path: orca.router.accountHome('a') },
      cloudRun: {
        account: { label: 'a', source: 'project' },
        accountKey: keyOf('a@example.test'),
        source: 'github',
        commit: 'c0ffee'
      }
    })
    expect(await runClaude(record)).toBe('a@example.test')

    for (const active of ['a', null, 'b']) {
      orca.settings.activeClaudeManagedAccountId = active
      orca.start()
      const again = restarted(record)
      expect(again.cloudRun).toEqual(record.cloudRun)
      expect(await runClaude(again)).toBe('a@example.test')
      expect(await bringBackProblem(again)).toBeNull()
    }
  })

  it('never falls to another account when the project’s can’t run', async () => {
    const orca = setup('a', 'b')
    const record = await orca.create()
    // At its limit it still is the project's account: the vendor says so there.
    installChatAccountSpentReader(() => true)
    expect((await orca.create()).accountChoice).toBe('a')

    rmSync(join(orca.router.accountHome('a'), '.claude.json'))
    await expect(orca.create()).rejects.toMatchObject({
      code: 'cloud_account_not_connected',
      data: { problem: { code: 'cloud_account_not_connected', account: 'a' } }
    })
    await expect(runClaude(record)).rejects.toThrow('cloud_account_not_connected')
    expect(await bringBackProblem(record)).toBe('cloud_account_not_connected')

    orca.settings.claudeManagedAccounts = [saved('b')]
    await expect(orca.create()).rejects.toMatchObject({ code: 'cloud_account_not_connected' })
    await expect(setup('9router', 'b').create()).rejects.toMatchObject({
      code: 'cloud_account_not_connected'
    })
  })

  it('neither starts, reads nor answers once the account’s folder holds another login', async () => {
    const orca = setup('a', 'b')
    const record = await orca.create()
    signIn(orca.router.accountHome('a'), 'b@example.test')
    await expect(runClaude(record)).rejects.toThrow('cloud_account_changed')
    expect(await bringBackProblem(record)).toBe('cloud_account_changed')
    await expect(orca.create()).rejects.toMatchObject({ code: 'cloud_account_changed' })
  })

  it('stays on the computer’s default when Orca opens with another CLAUDE_CONFIG_DIR', async () => {
    const orca = setup('system', 'b')
    const other = join(home, 'other')
    signIn(other, 'other@example.test')
    vi.stubEnv('CLAUDE_CONFIG_DIR', other)
    const record = await orca.create()
    expect(record.accountHome).toMatchObject({ path: join(home, '.claude') })
    expect(record.cloudRun?.accountKey).toBe(keyOf('default@example.test'))
    expect(await runClaude(record)).toBe('default@example.test')
    // A project's environment can point Claude at another sign-in too.
    const elsewhere = { HOME: other, CLAUDE_SECURESTORAGE_CONFIG_DIR: '' }
    expect(await runClaude(record, elsewhere)).toBe('default@example.test')
    orca.start({ CLAUDE_CONFIG_DIR: other })
    expect(await runClaude(restarted(record))).toBe('default@example.test')
    // Naming even the default folder makes Claude look for another sign-in.
    vi.stubEnv('CLAUDE_CONFIG_DIR', join(home, '.claude'))
    signIn(join(home, '.claude'), 'other@example.test')
    expect(await runClaude(restarted(record))).toBe('default@example.test')
    expect(await bringBackProblem(record)).toBeNull()
  })

  it('stays on the computer’s default when a saved account becomes the active one', async () => {
    const orca = setup(undefined, null)
    const record = await orca.create()
    expect(record).toMatchObject({
      accountChoice: 'system',
      cloudRun: { account: { label: 'default', source: 'active' } }
    })
    orca.settings.activeClaudeManagedAccountId = 'b'
    orca.start()
    expect(await runClaude(restarted(record))).toBe('default@example.test')
    expect((await orca.create()).cloudRun?.account).toEqual({ label: 'b', source: 'active' })
  })

  it('is told by the name the person gave it, and never by a part of its email', async () => {
    const orca = setup('a', 'b')
    const words = async () => cloudAccountWords((await orca.create()).cloudRun!.account)
    expect(await words()).toContain("used: one with no name, this project's default.")
    const key = accountIdentityKey('claude', { email: 'a@example.test', organization: 'org' })!
    orca.settings.accountNames = { [key]: { name: 'Team', updatedAt: 1 } }
    expect(await words()).toContain('used: "Team", this project\'s default.')
    // One saved before Orca noted where the label came from.
    expect(cloudAccountWords({ label: 'a', source: 'active' })).not.toContain('"a"')
  })

  it('forks a cloud chat only to the login that has its conversation', async () => {
    const orca = setup(undefined, 'a')
    const source = await orca.create()
    orca.settings.activeClaudeManagedAccountId = 'b'
    const fork = await orca.create(undefined, source)
    expect(fork.accountChoice).toBe('a')
    expect(await runClaude(fork)).toBe('a@example.test')
    await expect(setup('b', 'b').create(undefined, source)).rejects.toMatchObject({
      code: 'cloud_account_mismatch'
    })

    const onDefault = setup(undefined, null)
    const old = await onDefault.create()
    signIn(home, 'other@example.test')
    await expect(onDefault.create(undefined, old)).rejects.toMatchObject({
      code: 'cloud_account_changed'
    })
  })

  it('takes --account only where the project names no other', async () => {
    await expect(setup('a', 'b').create('b')).rejects.toMatchObject({
      code: 'cloud_account_mismatch',
      data: { problem: { account: 'a', requested: 'b' } }
    })
    expect((await setup('a', 'b').create('a')).cloudRun?.account.source).toBe('project')
    const free = await setup(undefined, 'b').create('a')
    expect(free).toMatchObject({ accountChoice: 'a', cloudRun: { account: { source: 'chosen' } } })
    expect(await runClaude(free)).toBe('a@example.test')
  })
})
