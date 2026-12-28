import { useCallback, useMemo } from 'react'
import { useAppStore } from '@/store'
import { useNewChatOptionSnapshot } from '@/components/native-chat/session/options/structured/use-new-chat-option-snapshot'
import { encodeStructuredAgentSessionOptionValue } from '../../../../shared/agent-session/options/selection/structured-agent-session-option-codec'
import {
  pendingCreationChatAgent,
  pendingCreationChatOptions,
  type PendingWorktreeCreation
} from '@/lib/workspace/creation/pending-worktree-creation'
import { rememberChosenModel } from '@/lib/agent-session/options/native-chat-session-option-settings-write'
import {
  setPendingChatOption,
  useCreateAccountLock,
  usePendingNativeChatAccount
} from './use-pending-native-chat-account'
import { usePendingNativeChatHarnessSwitch } from './use-pending-native-chat-harness-switch'
import type { SessionOptionsSurface } from '../../../../shared/native-chat/input/native-chat-session-options'

export function usePendingNativeChatOptions(
  entry: PendingWorktreeCreation | undefined,
  executionHostId: string | undefined,
  worktreeId: string | undefined
) {
  const agent = pendingCreationChatAgent(entry)
  const creationId = entry?.creationId
  const keepOption = useCallback(
    (id: string, value: string): boolean =>
      setPendingChatOption(
        creationId ? useAppStore.getState().pendingWorktreeCreations[creationId] : undefined,
        agent,
        id,
        value
      ),
    [agent, creationId]
  )
  const creating = entry?.status === 'creating'
  const { target, snapshot, demandModelCatalog, chosenModel } = useNewChatOptionSnapshot({
    scope: creationId,
    agent,
    picks: pendingCreationChatOptions(entry),
    executionHostId,
    worktreeId,
    locked: entry?.chatInputHandedOff === true
  })
  const surface = useMemo<SessionOptionsSurface>(
    () => ({
      getSnapshot: () => snapshot,
      admits: (id) => creating && snapshot.some((option) => option.id === id && option.settable),
      demandModelCatalog,
      setOption: async (id, value) => {
        const encoded = encodeStructuredAgentSessionOptionValue(id, value)
        if (
          encoded !== null &&
          snapshot.some((option) => option.id === id && option.settable) &&
          keepOption(id, encoded) &&
          creationId &&
          agent &&
          target &&
          (id === 'model' || id === 'effort')
        ) {
          rememberChosenModel(
            target,
            agent,
            { ...(chosenModel ? { model: chosenModel } : {}), [id]: encoded },
            creationId
          )
        }
        return { snapshot }
      },
      invokeAction: async () => ({ snapshot }),
      subscribe: () => () => {}
    }),
    [agent, chosenModel, creating, creationId, demandModelCatalog, keepOption, snapshot, target]
  )
  const accountLock = useCreateAccountLock(target)
  const harnessSwitch = usePendingNativeChatHarnessSwitch(entry, target, worktreeId, accountLock)
  const chatAccount = usePendingNativeChatAccount(
    entry,
    target,
    worktreeId,
    accountLock,
    keepOption
  )
  return { surface, snapshot, harnessSwitch, chatAccount }
}
