import { describe, expect, it } from 'vitest'
import { agentSessionRecordFixture } from '../../../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import { encodeAgentSessionRecord } from '../../../../shared/agent-session/lifecycle/records/agent-session-record-stored-form'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { codexProviderHandle } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import { isReadableAgentSessionStoreRecord } from './agent-session-store-row-rules'
import { switchedAgentSessionRecord } from './agent-session-agent-switch-record'
import { commitAgentSessionProviderSwitch } from './agent-session-record-provider-switch'

const CODEX_HOME = { variable: 'CODEX_HOME', path: '/home/user/.codex' }

function claudeChat(permissionMode: string): AgentSessionRecord {
  return {
    ...agentSessionRecordFixture(),
    options: { model: 'opus' },
    launchArgs: ['--verbose'],
    launchedAccount: { fence: 7, accountHome: agentSessionRecordFixture().accountHome },
    acquiredAccount: { anything: true },
    permissionMode
  }
}

// What the store writes must load back, or the commit throws and the switch is lost.
const savesAndLoads = (record: AgentSessionRecord) =>
  isReadableAgentSessionStoreRecord(
    record.sessionId,
    JSON.parse(JSON.stringify(encodeAgentSessionRecord(record)))
  )

describe('switchedAgentSessionRecord', () => {
  it('starts another agent fresh and keeps the old conversations attributable', () => {
    const source = claudeChat('ask')
    const switched = switchedAgentSessionRecord(source, {
      switchId: 'switch-1',
      kind: 'agent',
      provider: 'codex',
      accountHome: CODEX_HOME,
      accountChoice: null,
      now: 5_000
    })

    expect(switched).not.toHaveProperty('options')
    expect(switched).not.toHaveProperty('launchArgs')
    expect(switched).not.toHaveProperty('launchedAccount')
    expect(switched).not.toHaveProperty('acquiredAccount')
    expect(switched).toMatchObject({
      provider: 'codex',
      accountHome: CODEX_HOME,
      permissionMode: 'ask',
      providerHandleChain: [],
      providerSegments: [
        { provider: 'claude', startedAt: source.createdAt },
        { provider: 'codex', startedAt: 5_000, switchOperationId: 'switch-1' }
      ],
      retiredConversations: [
        {
          provider: 'claude',
          accountHome: source.accountHome,
          providerSessionIds: ['provider-session-alpha-1']
        }
      ]
    })
    expect(savesAndLoads(switched)).toBe(true)

    // Back again: both stretches' conversations stay, and a mode the new agent supports is kept.
    const back = switchedAgentSessionRecord(
      {
        ...switched,
        permissionMode: 'full-access',
        providerHandleChain: [
          { ...source.providerHandleChain[0]!, handle: codexProviderHandle('thread-1') }
        ]
      },
      { switchId: 'switch-2', kind: 'agent', provider: 'claude', accountChoice: null, now: 6_000 }
    )
    expect(back.retiredConversations?.map((retired) => retired.provider)).toEqual([
      'claude',
      'codex'
    ])
    expect(back.permissionMode).toBe('full-access')
    expect(savesAndLoads(back)).toBe(true)
  })

  it.each([
    { chatKind: 'project', workspaceKind: 'git-worktree' as const, workspaceId: 'workspace-1' },
    { chatKind: 'bot', workspaceKind: 'folder' as const, workspaceId: 'folder:bot-home-1' }
  ])(
    'preserves supported permissions across Claude, Codex and Antigravity in $chatKind chats',
    ({ workspaceKind, workspaceId }) => {
      const preservedPairs: { from: string; to: string; mode: string }[] = [
        // Full access: supported by all three in both directions
        { from: 'claude', to: 'codex', mode: 'full-access' },
        { from: 'codex', to: 'claude', mode: 'full-access' },
        { from: 'claude', to: 'antigravity', mode: 'full-access' },
        { from: 'antigravity', to: 'claude', mode: 'full-access' },
        { from: 'codex', to: 'antigravity', mode: 'full-access' },
        { from: 'antigravity', to: 'codex', mode: 'full-access' },
        // Ask for approval: supported by all three in both directions
        { from: 'claude', to: 'codex', mode: 'ask' },
        { from: 'codex', to: 'claude', mode: 'ask' },
        { from: 'claude', to: 'antigravity', mode: 'ask' },
        { from: 'antigravity', to: 'claude', mode: 'ask' },
        { from: 'codex', to: 'antigravity', mode: 'ask' },
        { from: 'antigravity', to: 'codex', mode: 'ask' },
        // Approve for me (auto): supported by Claude <-> Codex
        { from: 'claude', to: 'codex', mode: 'auto' },
        { from: 'codex', to: 'claude', mode: 'auto' },
        { from: 'claude', to: 'antigravity', mode: 'auto' },
        { from: 'antigravity', to: 'claude', mode: 'auto' },
        { from: 'codex', to: 'antigravity', mode: 'auto' },
        { from: 'antigravity', to: 'codex', mode: 'auto' },
        // Accept edits: supported by Claude <-> Antigravity
        { from: 'claude', to: 'antigravity', mode: 'accept-edits' },
        { from: 'antigravity', to: 'claude', mode: 'accept-edits' }
      ]

      for (const { from, to, mode } of preservedPairs) {
        const base = claudeChat(mode)
        const source: AgentSessionRecord = {
          ...base,
          provider: from,
          location: { ...base.location, workspaceKind, workspaceId }
        }
        const switched = switchedAgentSessionRecord(source, {
          switchId: `switch-${from}-${to}-${mode}`,
          kind: 'agent',
          provider: to,
          accountHome: CODEX_HOME,
          accountChoice: null,
          now: 5_000
        })
        expect(switched.permissionMode, `${from} -> ${to} (${mode})`).toBe(mode)
        expect(savesAndLoads(switched)).toBe(true)
      }

      const unsupportedPairs: { from: string; to: string; mode: string }[] = [
        { from: 'claude', to: 'codex', mode: 'accept-edits' },
        { from: 'antigravity', to: 'codex', mode: 'accept-edits' }
      ]

      for (const { from, to, mode } of unsupportedPairs) {
        const base = claudeChat(mode)
        const source: AgentSessionRecord = {
          ...base,
          provider: from,
          location: { ...base.location, workspaceKind, workspaceId }
        }
        const switched = switchedAgentSessionRecord(source, {
          switchId: `switch-${from}-${to}-${mode}`,
          kind: 'agent',
          provider: to,
          accountHome: CODEX_HOME,
          accountChoice: null,
          now: 5_000
        })
        expect(switched.permissionMode, `${from} -> ${to} (${mode})`).toBe('pending')
        expect(savesAndLoads(switched)).toBe(true)
      }
    }
  )

  it('keeps the conversation and options on another account of the same agent', () => {
    const source = claudeChat('auto')
    const switched = switchedAgentSessionRecord(source, {
      switchId: 'switch-1',
      kind: 'account',
      provider: 'claude',
      accountChoice: 'system',
      now: 5_000
    })

    expect(switched).toMatchObject({
      provider: 'claude',
      accountChoice: 'system',
      options: source.options,
      launchArgs: source.launchArgs,
      permissionMode: 'auto',
      providerHandleChain: source.providerHandleChain
    })
    expect(switched).not.toHaveProperty('retiredConversations')
    expect(savesAndLoads(switched)).toBe(true)
  })

  it('clears stagedTargetSelection when switching to another agent', () => {
    const source: AgentSessionRecord = {
      ...claudeChat('auto'),
      stagedTargetSelection: { agent: 'antigravity', options: { model: 'gemini-4-neon' } }
    }
    const switched = switchedAgentSessionRecord(source, {
      switchId: 'switch-clear-staged',
      kind: 'agent',
      provider: 'codex',
      accountHome: CODEX_HOME,
      accountChoice: null,
      now: 7_000
    })

    expect(switched.stagedTargetSelection).toBeUndefined()
    expect(savesAndLoads(switched)).toBe(true)
  })
  it('keeps what an already switched chat owes and shows when the model menu switches it again', () => {
    const switched = switchedAgentSessionRecord(claudeChat('ask'), {
      switchId: 'switch-1',
      kind: 'agent',
      provider: 'codex',
      accountHome: CODEX_HOME,
      accountChoice: 'codex-side',
      now: 5_000
    })
    expect(switched.accountChoice).toBe('codex-side')
    const again = commitAgentSessionProviderSwitch(
      { ...switched, lease: { ...switched.lease, ownerProcess: null, claimStatus: 'released' } },
      {
        provider: 'claude',
        accountHome: agentSessionRecordFixture().accountHome,
        accountChoice: 'work',
        now: 6_000
      }
    )
    expect(again).toMatchObject({ provider: 'claude', accountChoice: 'work' })
    expect(again.providerSegments).toEqual(switched.providerSegments)
    expect(again.retiredConversations).toEqual(switched.retiredConversations)
    expect(again.pendingHandoff).toEqual(switched.pendingHandoff)
    expect(savesAndLoads(again)).toBe(true)
  })
})
