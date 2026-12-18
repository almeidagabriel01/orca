import { beforeEach, describe, expect, it } from 'vitest'
import {
  forgetLastKnownChatSelections,
  readLastKnownChatSelection,
  rememberLastKnownChatSelection,
  resetLastKnownChatSelectionsForTests,
  resolveStructuredChatActiveAgent
} from './last-known-chat-selection'
import { firstFrameOptionState } from '@/components/native-chat/session/options/structured/structured-agent-session-option-first-frame'

const VPS_TARGET = { kind: 'environment' as const, environmentId: 'env-vps' }

describe('last-known chat selection cache', () => {
  beforeEach(() => {
    resetLastKnownChatSelectionsForTests()
  })

  it('returns the real agent, account and model synchronously on frame 0 when reopening a bot chat', () => {
    rememberLastKnownChatSelection(VPS_TARGET, 'bot-proops-home', {
      agent: 'claude',
      accountChoice: 'beyond',
      model: 'claude-opus-4-6'
    })

    // Remote feed has not arrived yet (hostAgent is null); tab still carries a stale/default agent.
    expect(resolveStructuredChatActiveAgent(VPS_TARGET, 'bot-proops-home', null, 'codex')).toBe(
      'claude'
    )

    const frame0 = firstFrameOptionState('claude', VPS_TARGET, {
      newLaunch: false,
      seedsModel: false,
      sessionId: 'bot-proops-home'
    })
    expect(frame0.accountChoice).toBe('beyond')
    expect(frame0.record.values.model?.value).toBe('claude-opus-4-6')
  })

  it('drops previous provider account and model when the chat switches agents, and rejects foreign models', () => {
    rememberLastKnownChatSelection(VPS_TARGET, 'bot-pessoal-home', {
      agent: 'claude',
      accountChoice: 'beyond',
      model: 'claude-opus-4-6'
    })

    rememberLastKnownChatSelection(VPS_TARGET, 'bot-pessoal-home', {
      agent: 'antigravity',
      model: 'gemini-4-neon'
    })
    expect(readLastKnownChatSelection(VPS_TARGET, 'bot-pessoal-home')).toMatchObject({
      agent: 'antigravity',
      model: 'gemini-4-neon'
    })
    expect(
      readLastKnownChatSelection(VPS_TARGET, 'bot-pessoal-home')?.accountChoice
    ).toBeUndefined()

    // Foreign Gemini model must never be stored on a Claude chat.
    rememberLastKnownChatSelection(VPS_TARGET, 'bot-claude-only', {
      agent: 'claude',
      model: 'gemini-4-neon'
    })
    expect(readLastKnownChatSelection(VPS_TARGET, 'bot-claude-only')?.model).toBeUndefined()

    forgetLastKnownChatSelections(VPS_TARGET, ['bot-pessoal-home'])
    expect(readLastKnownChatSelection(VPS_TARGET, 'bot-pessoal-home')).toBeUndefined()
  })
})
