// A bot's Home Chat sets the bot's default agent, so switching its agent there asks first. Its other
// chats switch on their own and mark their divider "This chat only".
import { createContext, useMemo } from 'react'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import {
  useNativeChatHarnessSwitch,
  type NativeChatHarnessSwitchControl
} from '../../native-chat/session/options/structured/use-native-chat-harness-switch'
import { useConfirmBotHomeAgentSwitch } from '../home-chat/bot-home-agent-switch-confirm'
import { botHostHas } from '@/lib/bot-host-status'
import { AGENT_SESSION_CONFIRMED_HOME_SWITCH_CAPABILITY } from '#shared/agent-session/capabilities/agent-session-runtime-capabilities'
import { useBotForWorkspace } from '@/lib/bots/workspaces/bot-workspace'

/** Set in a bot's chat other than its Home Chat, where a switch leaves the bot's default alone. */
export type BotChatSwitchScope = { botName: string; defaultAgent: string }

export const BotChatSwitchScopeContext = createContext<BotChatSwitchScope | null>(null)

/** The chat's harness switch: it asks first in the bot's Home Chat and passes scope for its other chats. */
export function useBotChatHarnessSwitch(
  ownerWorktreeId: string | null | undefined,
  args: Parameters<typeof useNativeChatHarnessSwitch>[0]
): {
  harnessSwitch: NativeChatHarnessSwitchControl | null
  switchScope: BotChatSwitchScope | null
} {
  const control = useNativeChatHarnessSwitch(args)
  const { sessionId } = args
  // The chat's own host: another host's bot can share its home id.
  const hostId = getRuntimeTargetHostId(args.target)
  const bot = useBotForWorkspace(ownerWorktreeId ?? null, hostId)
  const confirmHomeSwitch = useConfirmBotHomeAgentSwitch()
  // A teammate's chats never change the bot's default, so they neither ask nor note it.
  // Only the bot's own workspace: a view of a teammate's workspace holds their chats.
  const ownersBot =
    bot !== null &&
    !bot.shareViewer &&
    ownerWorktreeId === folderWorkspaceKey(bot.folderWorkspaceId)
  const place = !ownersBot ? null : bot.chatSessionId === sessionId ? 'home' : 'other'
  const botName = bot?.name
  const defaultAgent = bot?.agent
  const switchScope = useMemo(
    () =>
      place === 'other' && botName !== undefined && defaultAgent !== undefined
        ? { botName, defaultAgent }
        : null,
    [place, botName, defaultAgent]
  )
  const harnessSwitch = useMemo(() => {
    if (!control || control.unavailable || place === null || !botName) {
      return control
    }
    if (place === 'other') {
      return { ...control, localOnly: true as const }
    }
    const { switchTo, chooseAccount, activeAgent, selectedAgent } = control
    // A model, effort or account change within the chosen agent, or going back, applies quietly.
    const ask = async (agent: string): Promise<boolean | 'declined'> => {
      if (agent === activeAgent || agent === selectedAgent) {
        return false
      }
      return (await confirmHomeSwitch(botName, agent))
        ? botHostHas(hostId, AGENT_SESSION_CONFIRMED_HOME_SWITCH_CAPABILITY)
        : 'declined'
    }
    return {
      ...control,
      localOnly: true as const,
      switchTo: async (
        agent: string,
        options?: Readonly<Record<string, string>>,
        modelLabel?: string
      ): Promise<boolean> => {
        const answer = await ask(agent)
        return answer === 'declined' ? false : switchTo(agent, options, modelLabel, answer)
      },
      ...(chooseAccount
        ? {
            chooseAccount: async (
              agent: string,
              accountChoice: string
            ): Promise<boolean | 'declined'> => {
              const answer = await ask(agent)
              return answer === 'declined' ? answer : chooseAccount(agent, accountChoice, answer)
            }
          }
        : {})
    }
  }, [control, place, botName, confirmHomeSwitch, hostId])
  return { harnessSwitch, switchScope }
}
