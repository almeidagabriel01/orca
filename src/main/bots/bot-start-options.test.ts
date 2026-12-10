import { describe, expect, it } from 'vitest'
import { botStartAccount, findReusableEmptyBotChat } from './bot-start-options'
import { makeTestBot } from './bot.test-fixture'
import { BotSchema } from '../../shared/bot-types'
import { applyBotUpdates } from '../../shared/rpc-contract/bots-params'
import { AGENT_CHAT_ACCOUNT_OPTION_ID as ACCOUNT } from '../../shared/agent-launch/accounts/agent-chat-account-choice'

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
      findReusableEmptyBotChat(
        chats,
        new Set(['other', 'own']),
        store,
        b,
        () => true,
        () => ({})
      )
    expect(find(bot)).toBe('own')
    // Without an account of its own, the bot reuses any empty chat as before.
    expect(find(applyBotUpdates(bot, { agentAccount: null }))).toBe('other')
  })
})
