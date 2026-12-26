import { describe, expect, it } from 'vitest'
import type { AgentSessionModelOption } from '../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import { agentSessionRecordFixture } from '../../../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import { commitAgentSessionProviderSwitch } from '../../../runtime/agent-session/records/agent-session-record-provider-switch'
import { structuredAgentSessionOptionModels } from './structured-agent-session-option-models'
import { structuredAgentSessionOptionOverridesRefusal } from './structured-agent-session-option-intent'

describe('cross-provider model and account reconciliation', () => {
  it('never injects a foreign provider model into Claude model options', () => {
    const claudeCatalog: AgentSessionModelOption[] = [
      { id: 'claude-opus-4-6', label: 'Opus 4.6', isDefault: true, efforts: [] }
    ]
    const models = structuredAgentSessionOptionModels(
      'claude',
      claudeCatalog,
      'gemini-4-neon',
      (row) => row
    )
    expect(models.map((m) => m.id)).toEqual(['claude-opus-4-6'])
  })

  it('refuses setting a Gemini model option on a Claude session', () => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: partial test fixture, only these fields are read
    const agents = {
      definition: (provider: string) =>
        provider === 'claude'
          ? { restingOptions: { acceptsKey: (key: string) => key === 'model' } }
          : null
    } as Parameters<typeof structuredAgentSessionOptionOverridesRefusal>[0]

    expect(
      structuredAgentSessionOptionOverridesRefusal(agents, 'claude', { model: 'gemini-4-neon' })
    ).not.toBeNull()
    expect(
      structuredAgentSessionOptionOverridesRefusal(agents, 'claude', { model: 'claude-opus-4-6' })
    ).toBeNull()
  })

  it('creates a Codex chat on an account of its own, and refuses one for Antigravity', () => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only presence is read.
    const agents = { definition: () => ({}) } as unknown as Parameters<
      typeof structuredAgentSessionOptionOverridesRefusal
    >[0]
    const refusal = (agent: string, account: string) =>
      structuredAgentSessionOptionOverridesRefusal(agents, agent, { agentAccount: account })
    expect(refusal('codex', 'lime')).toBeNull()
    expect(refusal('codex', 'system')).toBeNull()
    expect(refusal('codex', '../lime')).not.toBeNull()
    expect(refusal('antigravity', 'lime')).not.toBeNull()
  })

  it('drops Claude accountChoice when committing a provider switch to Antigravity', () => {
    const base = agentSessionRecordFixture()
    const source = {
      ...base,
      provider: 'claude',
      accountChoice: 'borage',
      lease: { ...base.lease, ownerProcess: null, claimStatus: 'released' as const }
    }
    const switched = commitAgentSessionProviderSwitch(source, {
      provider: 'antigravity',
      accountHome: { variable: 'AGY_HOME', path: '/home/user/.agy' },
      options: { model: 'gemini-4-neon' },
      now: 10_000
    })

    expect(switched.provider).toBe('antigravity')
    expect(switched.accountChoice).toBeUndefined()
    expect(switched.options?.model).toBe('gemini-4-neon')
  })
})
