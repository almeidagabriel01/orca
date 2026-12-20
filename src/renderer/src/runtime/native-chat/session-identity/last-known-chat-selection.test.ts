import { beforeEach, describe, expect, it } from 'vitest'
import {
  forgetLastKnownChatSelections,
  readLastKnownChatSelection,
  rememberLastKnownChatSelection,
  resetLastKnownChatSelectionsForTests,
  resolveStructuredChatActiveAgent
} from './last-known-chat-selection'
import { structuredAgentSessionSeedCatalog } from '../../../../../shared/agent-session/options/model-catalog/structured-agent-session-seed-catalog'
import { applyStructuredAgentSessionOptions } from '../../../../../shared/agent-session/options/structured-agent-session-options'
import {
  structuredAgentSessionShownSnapshot,
  structuredAgentSessionMessageSendControl
} from '../../../../../shared/agent-session/options/view/structured-agent-session-option-view'
import { harnessSwitcherValue } from '@/components/native-chat/session/options/controls/native-chat-harness-switcher-options'
import {
  recordHostModelCatalogSnapshot,
  forgetHostModelCatalogSnapshots
} from '../model-catalogs/host-model-catalog-snapshots'
import {
  firstFrameOptionState,
  rememberAnsweredChatOptionState
} from '@/components/native-chat/session/options/structured/structured-agent-session-option-first-frame'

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

  it('keeps the saved model and effort through reopen, picker and send while new chats use defaults', ({
    onTestFinished
  }) => {
    const target = { ...VPS_TARGET, environmentId: 'bot-host' }
    const launch = { sessionId: 'bot', newLaunch: false, seedsModel: false }
    const models = ['claude-opus-5-5', 'claude-sonnet-4-6'].map((id, index) => ({
      id,
      label: id,
      isDefault: index === 0,
      declaredDefaultEffort: 'medium',
      efforts: ['medium', 'high'].map((value) => ({ value, label: value }))
    }))
    recordHostModelCatalogSnapshot(target, 'claude', '', {
      origin: 'probe',
      fetchedAt: 1,
      models,
      listingNamesConfiguredModel: true
    })
    onTestFinished(() => forgetHostModelCatalogSnapshots(target))
    const saved = { model: 'claude-sonnet-4-6', effort: 'high' }
    const answer = (state: ReturnType<typeof firstFrameOptionState>) =>
      applyStructuredAgentSessionOptions(state, structuredAgentSessionSeedCatalog('claude')!, {
        models,
        current: {
          ...saved,
          defaulted: [],
          acceptedInputSources: { model: 'saved', effort: 'saved' }
        }
      })
    rememberAnsweredChatOptionState(
      target,
      'bot',
      'claude',
      true,
      answer(firstFrameOptionState('claude', target, launch))
    )
    const reopened = firstFrameOptionState('claude', target, launch)
    const picker = (state: typeof reopened) =>
      harnessSwitcherValue(undefined, 'claude', structuredAgentSessionShownSnapshot(state))?.choices
    expect(picker(reopened)).toMatchObject({ model: saved.model, options: { effort: 'high' } })
    expect(structuredAgentSessionMessageSendControl(reopened, false)).toEqual({})
    const confirmed = answer(reopened)
    expect(picker(confirmed)).toMatchObject({ model: saved.model, options: { effort: 'high' } })
    expect(structuredAgentSessionMessageSendControl(confirmed, false).selection).toMatchObject(
      saved
    )
    expect(
      picker(firstFrameOptionState('claude', target, { ...launch, newLaunch: true }))
    ).toMatchObject({
      model: 'claude-opus-5-5',
      options: { effort: 'medium' }
    })
    rememberLastKnownChatSelection(target, 'bot', { model: 'claude-opus-5-5' })
    expect(readLastKnownChatSelection(target, 'bot')?.effort).toBeUndefined()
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
