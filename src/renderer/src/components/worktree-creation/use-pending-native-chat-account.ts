import { useCallback, useMemo } from 'react'
import type { NativeChatAccountControl } from '@/components/native-chat/session/options/structured/use-structured-chat-account'
import {
  accountLockFor,
  type NativeChatAccountLock
} from '@/components/native-chat/session/options/structured/native-chat-account-lock'
import { worktreeLaunchWorkspace } from '@/lib/agent-session/launch/routing/agent-launch-route-input'
import {
  pendingCreationChatAgent,
  pendingCreationChatOptions,
  type PendingWorktreeCreation
} from '@/lib/workspace/creation/pending-worktree-creation'
import { findLaunchProjectRepo } from '@/runtime/agent-launch-settings/use-host-agent-launch-preferences'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import { executionHostIdForStructuredTarget } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import {
  AGENT_CHAT_ACCOUNT_OPTION_ID,
  AGENT_CHAT_HOST_ACCOUNT,
  agentSwitchesChatAccount
} from '../../../../shared/agent-launch/accounts/agent-chat-account-choice'
import { projectAgentAccountChoice } from '../../../../shared/agent-launch/choices/project-agent-launch-defaults'
import {
  AGENT_SESSION_CHAT_ACCOUNT_RUNTIME_CAPABILITY,
  AGENT_SESSION_CODEX_CHAT_ACCOUNT_RUNTIME_CAPABILITY
} from '../../../../shared/agent-session/lifecycle/operations/agent-session-create-capabilities'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'

/** Why each agent's account can't be set at a chat's create on this host. */
export function useCreateAccountLock(
  target: RuntimeClientTarget | null
): (agent: string) => NativeChatAccountLock | undefined {
  const claude = useStructuredAgentSessionHostCapabilityState(
    target,
    AGENT_SESSION_CHAT_ACCOUNT_RUNTIME_CAPABILITY
  )
  const codex = useStructuredAgentSessionHostCapabilityState(
    target,
    AGENT_SESSION_CODEX_CHAT_ACCOUNT_RUNTIME_CAPABILITY
  )
  return useCallback(
    (agent) =>
      agentSwitchesChatAccount(agent)
        ? accountLockFor(agent === 'codex' ? codex : claude)
        : undefined,
    [claude, codex]
  )
}

/** The account a chat still waiting for its worktree will start on. */
export function usePendingNativeChatAccount(
  entry: PendingWorktreeCreation | undefined,
  target: RuntimeClientTarget | null,
  worktreeId: string | undefined,
  accountLock: (agent: string) => NativeChatAccountLock | undefined,
  setOption: (id: string, value: string) => boolean
): NativeChatAccountControl | undefined {
  const agent = pendingCreationChatAgent(entry)
  const picked = pendingCreationChatOptions(entry)?.[AGENT_CHAT_ACCOUNT_OPTION_ID]
  const projectChoice = useAppStoreKey('repos', (repos) =>
    agent && target && worktreeId
      ? projectAgentAccountChoice(
          findLaunchProjectRepo(
            { repos },
            worktreeLaunchWorkspace(worktreeId),
            executionHostIdForStructuredTarget(target)
          ),
          agent
        )
      : undefined
  )
  const handedOff = entry?.chatInputHandedOff === true
  return useMemo(() => {
    if (!agent || !target) {
      return undefined
    }
    const lock = handedOff ? 'notReady' : accountLock(agent)
    return {
      target,
      choice: picked ?? projectChoice,
      ...(lock ? { lock } : {}),
      accountSwitch: {
        agent,
        busy: false,
        switchTo: async (next) =>
          setOption(AGENT_CHAT_ACCOUNT_OPTION_ID, next.accountChoice ?? AGENT_CHAT_HOST_ACCOUNT)
            ? 'switched'
            : 'failed'
      }
    }
  }, [accountLock, agent, handedOff, picked, projectChoice, setOption, target])
}

/** Keeps one choice of a chat whose worktree is still being created; false once its launch took them. */
export function setPendingChatOption(
  current: PendingWorktreeCreation | undefined,
  agent: string | null,
  id: string,
  value: string
): boolean {
  if (
    !current ||
    current.status !== 'creating' ||
    current.chatInputHandedOff ||
    pendingCreationChatAgent(current) !== agent
  ) {
    return false
  }
  appStoreActions.updatePendingWorktreeCreation(
    current.creationId,
    current.chatLaunchPick
      ? {
          chatLaunchPick: {
            agent: current.chatLaunchPick.agent,
            options: { ...current.chatLaunchPick.options, [id]: value }
          }
        }
      : { chatSessionOptions: { [id]: value } }
  )
  return true
}
