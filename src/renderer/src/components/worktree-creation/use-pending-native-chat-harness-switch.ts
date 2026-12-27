import { useCallback, useMemo } from 'react'
import { useAppStore } from '@/store'
import { rememberChosenModel } from '@/lib/agent-session/options/native-chat-session-option-settings-write'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  pendingCreationChatAgent,
  pendingCreationOpensNativeChat,
  type PendingWorktreeCreation
} from '@/lib/workspace/creation/pending-worktree-creation'
import { AGENT_CHAT_ACCOUNT_OPTION_ID } from '../../../../shared/agent-launch/accounts/agent-chat-account-choice'
import type { NativeChatAccountLock } from '@/components/native-chat/session/options/structured/native-chat-account-lock'
import { useHarnessSwitchAvailability } from '@/components/native-chat/session/options/structured/use-harness-switch-availability'
import type { NativeChatHarnessSwitchControl } from '@/components/native-chat/session/options/structured/use-native-chat-harness-switch'

export function usePendingNativeChatHarnessSwitch(
  entry: PendingWorktreeCreation | undefined,
  target: RuntimeClientTarget | null,
  worktreeId: string | undefined,
  accountLock: (agent: string) => NativeChatAccountLock | undefined
): NativeChatHarnessSwitchControl | null {
  const agent = pendingCreationChatAgent(entry)
  const creationId = entry?.creationId
  const { released, supported, unavailable } = useHarnessSwitchAvailability(target)
  const switchTo = useCallback(
    async (nextAgent: string, nextOptions?: Readonly<Record<string, string>>): Promise<boolean> => {
      const store = useAppStore.getState()
      const current = creationId ? store.pendingWorktreeCreations[creationId] : undefined
      if (
        !current ||
        current.status !== 'creating' ||
        current.chatInputHandedOff ||
        !pendingCreationOpensNativeChat(current) ||
        !released ||
        !isTuiAgent(nextAgent)
      ) {
        return false
      }
      const currentAgent = pendingCreationChatAgent(current)
      if (unavailable) {
        return nextAgent === currentAgent
      }
      if (!supported) {
        return false
      }
      if (nextAgent === currentAgent) {
        return true
      }
      store.updatePendingWorktreeCreation(current.creationId, {
        chatLaunchPick: {
          agent: nextAgent,
          options: nextOptions ? { ...nextOptions } : {}
        }
      })
      if (target) {
        rememberChosenModel(target, nextAgent, nextOptions, current.creationId)
      }
      return true
    },
    [creationId, released, supported, target, unavailable]
  )
  const chooseAccount = useCallback(
    (nextAgent: string, accountChoice: string) =>
      switchTo(nextAgent, { [AGENT_CHAT_ACCOUNT_OPTION_ID]: accountChoice }),
    [switchTo]
  )
  const canSwitch =
    entry !== undefined &&
    // A cloud creation keeps its agent: another one would run on this computer.
    !entry.request.runInCloud &&
    agent !== null &&
    target !== null &&
    released &&
    entry.status === 'creating' &&
    entry.chatInputHandedOff !== true &&
    pendingCreationOpensNativeChat(entry)
  return useMemo<NativeChatHarnessSwitchControl | null>(() => {
    if (!canSwitch || !agent || !target) {
      return null
    }
    if (unavailable) {
      return {
        activeAgent: agent,
        pendingSwitch: null,
        selectedAgent: agent,
        switching: false,
        target,
        ...(worktreeId ? { worktreeId } : {}),
        unavailable,
        switchTo
      }
    }
    if (!supported) {
      return null
    }
    return {
      activeAgent: agent,
      pendingSwitch: null,
      selectedAgent: agent,
      switching: false,
      target,
      ...(worktreeId ? { worktreeId } : {}),
      switchTo,
      chooseAccount,
      accountLock
    }
  }, [
    accountLock,
    agent,
    canSwitch,
    chooseAccount,
    supported,
    switchTo,
    target,
    unavailable,
    worktreeId
  ])
}
