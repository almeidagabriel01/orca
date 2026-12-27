import { describe, expect, it } from 'vitest'
import type { AgentChatPermissionMode } from '../../../shared/agent-launch/permissions/agent-chat-permission-values'
import {
  botEffectivePermissionMode,
  botStartAccount,
  findReusableEmptyBotChat
} from './bot-start-options'
import { makeTestBot } from '../core/bot.test-fixture'
import { BotSchema } from '../../../shared/bot-types'
import { applyBotUpdates } from '../../../shared/rpc-contract/bots-params'
import { AGENT_CHAT_ACCOUNT_OPTION_ID as ACCOUNT } from '../../../shared/agent-launch/accounts/agent-chat-account-choice'

describe('findReusableEmptyBotChat permissionMode matching', () => {
  it('never reuses a broader-access empty chat, only the expected mode or Ask after the Auto fallback', () => {
    const store = {
      getRecord: (id: string) =>
        id === 'empty-ask'
          ? { provider: 'claude', permissionMode: 'ask' }
          : { provider: 'claude', permissionMode: 'full-access' }
    }
    const tabbed = new Set(['empty-ask', 'empty-full'])
    const reuse = (
      chatIds: readonly string[],
      permissionMode: AgentChatPermissionMode | undefined,
      agentPermissionDefault: AgentChatPermissionMode = 'ask',
      fellBackToAsk = false
    ) =>
      findReusableEmptyBotChat(
        chatIds.map((chatId) => ({ chatId, empty: true })),
        tabbed,
        store,
        { agent: 'claude', permissionMode },
        () => true,
        {
          launchOptions: () => ({}),
          permissionMode: (bot) => botEffectivePermissionMode({ agentPermissionDefault }, bot),
          fellBackToAsk: () => fellBackToAsk
        }
      )

    // The broader chat comes first, so only the mode check keeps an Ask/Auto bot off it.
    const fullFirst = ['empty-full', 'empty-ask']
    expect(reuse(fullFirst, 'full-access')).toBe('empty-full')
    expect(reuse(fullFirst, 'auto', 'ask', true)).toBe('empty-ask')
    expect(reuse(fullFirst, 'auto')).toBeNull()
    expect(reuse(['empty-ask'], undefined, 'auto')).toBeNull()
    expect(reuse(fullFirst, 'ask')).toBe('empty-ask')
    expect(reuse(fullFirst, undefined)).toBe('empty-ask')
    expect(reuse(['empty-full'], 'auto')).toBeNull()
    expect(reuse(['empty-full'], 'ask')).toBeNull()
    expect(reuse(['empty-ask'], undefined, 'full-access')).toBeNull()
  })
})

describe("a bot's account", () => {
  const bot = makeTestBot({ agent: 'claude' })

  it('starts every new conversation on it until cleared or the agent changes', () => {
    const saved = applyBotUpdates(bot, { agentAccount: 'system' })
    expect(botStartAccount(saved)).toEqual({ [ACCOUNT]: 'system' })
    expect(botStartAccount(applyBotUpdates(saved, { agentAccount: null }))).toEqual({})
    const codex = applyBotUpdates(saved, { agent: 'codex' })
    expect(codex.agentAccount).toBeUndefined()
    // An account belongs to Claude: another agent never sends one, or create would refuse.
    expect(botStartAccount({ agent: 'codex', agentAccount: 'system' })).toEqual({})
  })

  it("starts a 9router bot's conversations and automation runs on the 9router", () => {
    const routed = applyBotUpdates(bot, { agentAccount: '9router' })
    expect(botStartAccount(routed)).toEqual({ [ACCOUNT]: '9router' })
  })

  it('falls back to the host selection for an account this host no longer has', () => {
    expect(botStartAccount({ agent: 'claude', agentAccount: 'removed-account' })).toEqual({})
  })

  it('reads a malformed saved account as unset instead of losing the bot', () => {
    const parsed = BotSchema.safeParse({ ...bot, agentAccount: 'host' })
    expect(parsed.success && parsed.data.agentAccount).toBeUndefined()
  })
})

describe('reusing an empty bot chat', () => {
  it("skips one opened on another account than the bot's own", () => {
    const bot = applyBotUpdates(makeTestBot({ agent: 'claude' }), { agentAccount: 'system' })
    const records: Record<string, { provider: string; accountChoice?: string }> = {
      other: { provider: 'claude', accountChoice: '9router' },
      own: { provider: 'claude', accountChoice: 'system' }
    }
    const store = { getRecord: (id: string) => records[id] ?? null }
    const chats = [
      { chatId: 'other', empty: true },
      { chatId: 'own', empty: true }
    ]
    const find = (b: typeof bot) =>
      findReusableEmptyBotChat(chats, new Set(['other', 'own']), store, b, () => true, {
        launchOptions: () => ({}),
        permissionMode: () => undefined,
        fellBackToAsk: () => false
      })
    expect(find(bot)).toBe('own')
    // Without an account of its own, the bot reuses any empty chat as before.
    expect(find(applyBotUpdates(bot, { agentAccount: null }))).toBe('other')
  })
})
