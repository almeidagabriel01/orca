import { describe, expect, it } from 'vitest'
import { nativeChatComposerSendState } from './native-chat-composer-send-state'
import { AGENT_CHAT_PERMISSION_PENDING } from '../../../../../../shared/agent-launch/permissions/agent-chat-permission-mode'
import { structuredAgentSessionPermissionDescriptor } from '../../../../../../shared/agent-session/options/permissions/structured-agent-session-permission-option'

function permissionSnapshot(agent: 'claude' | 'codex' | 'antigravity', permissionMode: string) {
  const descriptor = structuredAgentSessionPermissionDescriptor({
    record: { agent, values: {} },
    permissionMode
  })
  return descriptor ? [descriptor] : []
}

function sendStateFor(
  agent: 'claude' | 'codex' | 'antigravity',
  permissionMode: string,
  picked?: { agent: string; permissionMode?: string }
) {
  return nativeChatComposerSendState({
    agent,
    draft: 'Continue the refactor',
    messageDelivery: false,
    imageAttachments: [],
    pastedTextSaving: false,
    disabled: false,
    structuredTransport: {
      sendOut: false,
      sendBlockedReason: undefined,
      threadGoal: undefined,
      sendFollowUp: undefined,
      optionSnapshot: permissionSnapshot(agent, permissionMode),
      ...(picked
        ? {
            harnessSwitch: {
              activeAgent: agent,
              pendingSwitch: { agent: picked.agent },
              selectedAgent: picked.agent,
              switching: false,
              switchTo: async () => true,
              pickedTargetSelection: picked
            }
          }
        : {}),
      mcpPanel: undefined,
      promptSuggestion: undefined
    },
    editSession: undefined,
    isWorking: false,
    canStop: false
  })
}

describe('nativeChatComposerSendState pending permission', () => {
  it('blocks sending while permission is pending and unblocks once a supported mode is chosen', () => {
    const blockedCodex = sendStateFor('codex', AGENT_CHAT_PERMISSION_PENDING)
    expect(blockedCodex.sendHeld).toBe(true)
    expect(blockedCodex.sendButtonDisabled).toBe(true)
    expect(blockedCodex.sendBlockedReason).toBe('Choose a permission mode before sending')

    const unblockedCodex = sendStateFor('codex', 'full-access')
    expect(unblockedCodex.sendHeld).toBe(false)
    expect(unblockedCodex.sendButtonDisabled).toBe(false)
    expect(unblockedCodex.sendBlockedReason).toBeNull()

    const blockedAntigravity = sendStateFor('antigravity', AGENT_CHAT_PERMISSION_PENDING)
    expect(blockedAntigravity.sendHeld).toBe(true)
    expect(blockedAntigravity.sendButtonDisabled).toBe(true)
    expect(blockedAntigravity.sendBlockedReason).toBe('Choose a permission mode before sending')

    const unblockedAntigravity = sendStateFor('antigravity', 'accept-edits')
    expect(unblockedAntigravity.sendHeld).toBe(false)
    expect(unblockedAntigravity.sendButtonDisabled).toBe(false)
    expect(unblockedAntigravity.sendBlockedReason).toBeNull()
  })
  it('waits for a mode while the picked agent lacks the one the chat runs in', () => {
    expect(sendStateFor('claude', 'accept-edits', { agent: 'codex' }).sendHeld).toBe(true)
    expect(sendStateFor('claude', 'ask', { agent: 'codex' }).sendHeld).toBe(false)
    expect(sendStateFor('claude', 'own', { agent: 'codex' }).sendHeld).toBe(false)
    expect(sendStateFor('claude', 'accept-edits').sendHeld).toBe(false)
    expect(
      sendStateFor('claude', 'accept-edits', { agent: 'codex', permissionMode: 'ask' }).sendHeld
    ).toBe(false)
  })
})
