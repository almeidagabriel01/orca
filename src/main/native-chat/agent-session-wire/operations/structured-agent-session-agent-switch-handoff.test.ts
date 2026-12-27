import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import type { ClaudeProfileRouter } from '../../../claude-accounts/profiles/routing/claude-profile-router'
import { installClaudeProfileRouter } from '../../../claude-accounts/profiles/routing/claude-profile-installed-router'
import type { AgentSessionAgentSwitch } from '../../../runtime/agent-session/records/agent-session-agent-switch-record'
import {
  agentSwitchMarker,
  prepareAgentSwitchHandoff
} from './structured-agent-session-agent-switch-handoff'
import type { AccountNames } from '../../../../shared/agent-accounts/account-names'
import {
  agentSessionHasOlderTranscript,
  agentSessionTranscriptRows,
  latestAgentSessionContextClearSequence
} from '../../../../shared/agent-session/conversation-context/agent-session-context-clear'

const SAVED = { id: 'saved-b', email: 'b@example.com' }
const SYSTEM_EMAIL = 'system@example.com'

function installRouter(selected: string | null, names: AccountNames = {}): void {
  type Saved = ReturnType<ClaudeProfileRouter['savedAccount']>
  const router: Pick<
    ClaudeProfileRouter,
    'chosenProfile' | 'savedAccount' | 'systemDefaultLogin' | 'accountNames' | 'accountLogin'
  > = {
    accountNames: () => names,
    accountLogin: () => null,
    chosenProfile: (choice) => {
      const accountId = choice === undefined ? selected : choice === 'system' ? null : choice
      const target = { executionHostId: 'local', runtime: 'host' } as const
      return accountId ? { version: 1, accountId, target, home: `/h/${accountId}` } : null
    },
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the marker reads only email
    savedAccount: (id) => (id === SAVED.id ? ({ email: SAVED.email } as Saved) : undefined),
    systemDefaultLogin: () => ({
      email: SYSTEM_EMAIL,
      organizationUuid: null,
      organizationName: null
    })
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the marker calls only these five members
  installClaudeProfileRouter(router as ClaudeProfileRouter)
}

function mark(fromChoice: string | undefined, toChoice: string | null) {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the marker reads only provider and accountChoice
  const from = { provider: 'claude', accountChoice: fromChoice } as AgentSessionRecord
  const change: AgentSessionAgentSwitch = {
    sessionId: 'chat',
    fence: 1,
    switchId: 'switch',
    kind: 'account',
    provider: 'claude',
    accountChoice: toChoice,
    now: 0
  }
  return agentSwitchMarker(from, change, null).agentSwitch
}

afterEach(() => installClaudeProfileRouter(undefined))

it('names the login on every side of an account switch, the system one included', () => {
  installRouter(null)
  expect(mark(SAVED.id, 'system')).toMatchObject({
    fromAccountLabel: 'b',
    toAccountLabel: 'system'
  })
  expect(mark('system', SAVED.id)).toMatchObject({
    fromAccountLabel: 'system',
    toAccountLabel: 'b'
  })
  // Following the host names whichever login the host has selected.
  expect(mark('system', null)?.toAccountLabel).toBe('system')
  installRouter(SAVED.id)
  expect(mark('system', null)?.toAccountLabel).toBe('b')
  expect(mark('system', '9router')?.toAccountLabel).toBe('9router')
})

it("names each login by the user's name for it over its email", () => {
  // Names are keyed by login, so the saved account and System default each find theirs.
  installRouter(null, {
    [`claude:${SAVED.email}`]: { name: 'Work', updatedAt: 1 },
    [`claude:${SYSTEM_EMAIL}`]: { name: 'Home', updatedAt: 1 }
  })
  expect(mark(SAVED.id, 'system')).toMatchObject({
    fromAccountLabel: 'Work',
    toAccountLabel: 'Home'
  })
})

it("names a Codex account by the client's name for it, which the host has none of", () => {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the marker reads only provider and accountChoice
  const from = { provider: 'codex' } as AgentSessionRecord
  const change: AgentSessionAgentSwitch = {
    sessionId: 'chat',
    fence: 1,
    switchId: 'switch',
    kind: 'account',
    provider: 'codex',
    accountChoice: 'side',
    now: 0
  }
  const marker = agentSwitchMarker(from, change, null, 'Side')
  expect(marker.text).toBe('Switched to Side')
  expect(marker.agentSwitch?.toAccountLabel).toBe('Side')
  // Following the host again: the client's name never stands for the host's account.
  expect(agentSwitchMarker(from, { ...change, accountChoice: null }, null, 'Side').text).toBe(
    "Switched to the host's account"
  )
})

const PROVIDERS = ['claude', 'codex', 'antigravity'] as const
const PAIRS = PROVIDERS.flatMap((from) =>
  PROVIDERS.filter((to) => to !== from).map((to) => [from, to] as const)
)

it.each(PAIRS)('a %s chat continued on %s keeps the earlier chat on screen', (from, to) => {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the marker reads only provider and accountChoice
  const record = { provider: from } as AgentSessionRecord
  const change: AgentSessionAgentSwitch = {
    sessionId: 'chat',
    fence: 1,
    switchId: 'switch',
    kind: 'agent',
    provider: to,
    accountChoice: null,
    now: 0
  }
  const handoff = { promptPath: '/p', excerpt: 'raw transcript', transcriptPath: '/t.txt' }
  const marker = agentSwitchMarker(record, change, handoff)
  // As the journal writes the switch: the marker is the context-clear divider.
  const divider = {
    ...marker,
    contextClear: { operationId: 'switch', afterFence: 1, clearedAt: 0 }
  }
  const items = [
    { sequence: 1, body: { kind: 'status' as const, text: 'earlier question' } },
    { sequence: 2, body: { kind: 'status' as const, text: 'earlier answer' } },
    { sequence: 3, body: divider },
    { sequence: 4, body: { kind: 'status' as const, text: 'next answer' } }
  ]
  expect(agentSessionTranscriptRows(items).map((item) => item.sequence)).toEqual([1, 2, 3, 4])
  expect(agentSessionHasOlderTranscript(items, true)).toBe(true)
  // The new agent's context still starts at the switch.
  expect(latestAgentSessionContextClearSequence(items)).toBe(3)
})

it('names a file on this computer to a local agent only, never to a cloud one', async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), 'switch-handoff-'))
  const transcriptPath = '/home/someone/private/chat.md'
  const promptFor = async (agent: string): Promise<string> => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the handoff reads only these members
    const context = {
      deps: {
        store: { getConversation: () => ({ provider: 'claude', location: { workspaceId: 'w' } }) },
        journalDatabase: { stateDirectory }
      },
      conversation: async () => ({ journal: { cursor: () => undefined } })
    } as unknown as Parameters<typeof prepareAgentSwitchHandoff>[0]
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the read below is called
    const host = {
      continuationContext: async () => ({
        status: 'current',
        capturedText: 'User: keep the blue one',
        transcriptPath
      })
    } as unknown as Parameters<typeof prepareAgentSwitchHandoff>[1]
    const handoff = await prepareAgentSwitchHandoff(context, host, 'chat', { agent })
    return readFile(handoff!.promptPath, 'utf8')
  }
  try {
    const cloud = await promptFor('claude-cloud')
    expect(cloud).toContain('keep the blue one')
    expect(cloud).toContain('You work in the cloud')
    expect(cloud).not.toContain(transcriptPath)
    expect(await promptFor('codex')).toContain(transcriptPath)
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})
