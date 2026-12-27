import { describe, expect, it } from 'vitest'
import { AGENT_CHAT_PERMISSION_MODE_OPTION_ID } from '../../../../../../shared/agent-launch/permissions/agent-chat-permission-mode'
import { createOrcaSessionId } from '../../../../../../shared/agent-session/identity/orca-session-address'
import { RespondToQuestionParams } from '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-question-params'
import type { RpcContext } from '../../../core'
import {
  refuseAgentCloudChat,
  repliesWithoutPick,
  requireTargetSelectionAudience
} from '../creation/structured-agent-session-gate'
import { STRUCTURED_AGENT_SESSION_METHODS } from '../structured-agent-session'
import { STRUCTURED_AGENT_SESSION_PROMPT_RESPONSE_METHODS } from './structured-agent-session-prompt-response'

const TEST_ENVELOPE = {
  sessionId: 's1',
  clientOperationId: 'op1',
  expectedRuntimeFence: 1,
  payloadFingerprint: '0'.repeat(64)
}

function findMethod<
  Name extends (typeof STRUCTURED_AGENT_SESSION_PROMPT_RESPONSE_METHODS)[number]['name']
>(name: Name) {
  const method = STRUCTURED_AGENT_SESSION_PROMPT_RESPONSE_METHODS.find(
    (
      m
    ): m is Extract<
      (typeof STRUCTURED_AGENT_SESSION_PROMPT_RESPONSE_METHODS)[number],
      { name: Name }
    > => m.name === name
  )
  if (!method) {
    throw new Error(`Missing method ${name}`)
  }
  return method
}

function makeCtx(overrides: Partial<RpcContext> = {}): RpcContext {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stub only exercises caller gating before host lookup.
  return {
    caller: { kind: 'desktop' },
    ...overrides
  } as unknown as RpcContext
}

describe('structured-agent-session person caller gate', () => {
  it('rejects local-cli, plugin, paired agent, and orchestration callers for prompts and permissionMode', async () => {
    const approval = findMethod('agentSession.respondToApproval')
    const question = findMethod('agentSession.respondToQuestion')
    const setOption = findMethod('agentSession.setOption')
    const approvalParams = {
      envelope: TEST_ENVELOPE,
      itemId: 'item-1',
      expectedRevision: 1,
      optionId: 'allow'
    }
    const questionParams = {
      envelope: TEST_ENVELOPE,
      itemId: 'item-1',
      expectedRevision: 1,
      optionId: 'yes'
    }
    const permissionModeParams = {
      envelope: TEST_ENVELOPE,
      key: AGENT_CHAT_PERMISSION_MODE_OPTION_ID,
      value: 'full-access'
    }

    for (const ctx of [
      makeCtx({ caller: { kind: 'local-cli' } }),
      makeCtx({
        caller: { kind: 'desktop' },
        plugin: { key: 'p1', name: 'Test Plugin' }
      }),
      makeCtx({
        caller: { kind: 'paired-device', deviceId: 'd1', agent: true },
        clientKind: 'runtime'
      }),
      makeCtx({
        caller: { kind: 'paired-device', deviceId: 'd1' },
        orchestrationCaller: {
          address: 'orca_session_id:00000000-0000-4000-8000-000000000001',
          orcaSessionId: createOrcaSessionId(() => '00000000-0000-4000-8000-000000000001'),
          sessionId: createOrcaSessionId(() => '00000000-0000-4000-8000-000000000001'),
          workspaceId: 'w1',
          terminalHandle: null,
          paneKey: null
        }
      })
    ]) {
      await expect(approval.handler(approvalParams, ctx)).rejects.toThrow(
        'Only a person using Orca desktop or mobile can answer agent session prompts.'
      )
      await expect(question.handler(questionParams, ctx)).rejects.toThrow(
        'Only a person using Orca desktop or mobile can answer agent session prompts.'
      )
      await expect(setOption.handler(permissionModeParams, ctx)).rejects.toThrow(
        'Only a person using Orca desktop or mobile can change agent session permission mode.'
      )
    }
  })

  it('allows desktop, paired mobile, and older paired desktops without person-approvals capability past the gate', async () => {
    const approval = findMethod('agentSession.respondToApproval')
    const setOption = findMethod('agentSession.setOption')
    const approvalParams = {
      envelope: TEST_ENVELOPE,
      itemId: 'item-1',
      expectedRevision: 1,
      optionId: 'allow'
    }
    const permissionModeParams = {
      envelope: TEST_ENVELOPE,
      key: AGENT_CHAT_PERMISSION_MODE_OPTION_ID,
      value: 'full-access'
    }

    for (const ctx of [
      makeCtx({ caller: { kind: 'desktop' } }),
      makeCtx({ caller: { kind: 'paired-device', deviceId: 'm1' }, clientKind: 'mobile' }),
      makeCtx({
        caller: { kind: 'paired-device', deviceId: 'd-old' },
        clientKind: 'runtime',
        clientCapabilities: []
      })
    ]) {
      await expect(approval.handler(approvalParams, ctx)).rejects.toThrow(
        'structured_agent_session_unsupported'
      )
      await expect(setOption.handler(permissionModeParams, ctx)).rejects.toThrow(
        'structured_agent_session_unsupported'
      )
    }
  })

  it('accepts multi-question answer payloads with five or more questions up to the shared cap', () => {
    const validEnvelope = {
      sessionId: 'session-1',
      clientOperationId: 'op-1',
      expectedRuntimeFence: 1,
      payloadFingerprint: '0'.repeat(64)
    }
    const buildAnswers = (count: number) =>
      Array.from({ length: count }, (_, index) => ({
        questionId: `q${index + 1}`,
        optionIds: ['o1']
      }))

    expect(
      RespondToQuestionParams.safeParse({
        envelope: validEnvelope,
        itemId: 'item-1',
        expectedRevision: 1,
        answers: buildAnswers(5)
      }).success
    ).toBe(true)

    expect(
      RespondToQuestionParams.safeParse({
        envelope: validEnvelope,
        itemId: 'item-1',
        expectedRevision: 1,
        answers: buildAnswers(65)
      }).success
    ).toBe(false)
  })
})

describe('target selection account gate', () => {
  it("refuses an account named by a shared agent's guest, and only the account", () => {
    const guest = makeCtx({
      callerScope: { kind: 'bot-share', botId: 'bot-1', accountId: 'guest-1' }
    })
    const target = { agent: 'claude', accountChoice: 'system' }
    expect(() => requireTargetSelectionAudience(guest, target)).toThrow(
      "is not available to a shared agent's teammates"
    )
    expect(() => requireTargetSelectionAudience(guest, { agent: 'claude' })).not.toThrow()
    expect(() =>
      requireTargetSelectionAudience(makeCtx({ callerScope: { kind: 'owner' } }), target)
    ).not.toThrow()
  })

  it("refuses a guest's account pick made as a chat option too", async () => {
    const guest = makeCtx({
      callerScope: { kind: 'bot-share', botId: 'bot-1', accountId: 'guest-1' }
    })
    const params = {
      envelope: {
        sessionId: 'session-1',
        clientOperationId: 'op-1',
        expectedRuntimeFence: 1,
        payloadFingerprint: '0'.repeat(64)
      },
      key: 'agentAccount',
      value: 'system'
    }
    await expect(findMethod('agentSession.setOption').handler(params, guest)).rejects.toThrow(
      "is not available to a shared agent's teammates"
    )
  })
})

describe('cloud chat start gate', () => {
  it('refuses an agent that moves a chat into the cloud by switching its agent', async () => {
    const switchAgent = STRUCTURED_AGENT_SESSION_METHODS.find(
      (method) => method.name === 'agentSession.switchAgent'
    )
    const params = { envelope: TEST_ENVELOPE, target: { agent: 'claude-cloud' } }
    for (const caller of [
      { kind: 'local-cli' },
      { kind: 'paired-device', deviceId: 'd1', agent: true }
    ] as const) {
      const context = makeCtx({ caller, runtime: undefined })
      await expect(
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the method is found by its name.
        Promise.resolve(switchAgent?.handler(params as never, context))
      ).rejects.toThrow('Only a person can start a cloud chat')
    }
  })

  it("keeps a shared agent's guest from starting a cloud chat on the owner's account", () => {
    const share = { kind: 'bot-share', botId: 'bot-1', accountId: 'guest-1' } as const
    for (const callerScope of [
      share,
      { ...share, workspaceTier: true },
      { ...share, workspaceTier: true, viewedBy: { accountId: 'guest-2' } }
    ] as const) {
      const guest = makeCtx({ callerScope })
      expect(() => refuseAgentCloudChat(guest, 'claude-cloud', 'claude')).toThrow(
        'Only the owner of the account can start a cloud session'
      )
      // A reply in a chat that already runs there names its agent too, and picks nothing.
      expect(() => refuseAgentCloudChat(guest, 'claude-cloud', 'claude-cloud')).not.toThrow()
      expect(repliesWithoutPick(guest, 'claude-cloud')).toBe(true)
    }
    const ownersView = makeCtx({ callerScope: { ...share, viewedBy: 'owner' } })
    expect(() => refuseAgentCloudChat(ownersView, 'claude-cloud', 'claude')).not.toThrow()
    expect(() =>
      refuseAgentCloudChat(makeCtx({ callerScope: { kind: 'owner' } }), 'claude-cloud', 'claude')
    ).not.toThrow()
  })
})
