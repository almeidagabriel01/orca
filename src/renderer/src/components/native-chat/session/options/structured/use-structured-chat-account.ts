import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import {
  AGENT_CHAT_ACCOUNT_OPTION_ID,
  AGENT_CHAT_HOST_ACCOUNT,
  agentSupportsChatAccountChoice
} from '../../../../../../../shared/agent-launch/accounts/agent-chat-account-choice'
import { AGENT_SESSION_CHAT_ACCOUNT_RUNTIME_CAPABILITY } from '../../../../../../../shared/agent-session/lifecycle/operations/agent-session-create-capabilities'
import {
  AGENT_SESSION_AGENT_SWITCH_RUNTIME_CAPABILITY,
  type AgentSessionAgentSwitchTarget
} from '../../../../../../../shared/agent-session/conversation-context/agent-session-agent-switch'
import { switchStructuredAgentSessionAgent } from '@/runtime/native-chat/requests/structured-agent-session-switch-agent'
import {
  chatProviderAgents,
  useHostStructuredAgentsVersion
} from '@/runtime/native-chat/agent-catalogs/chat-provider-agents'
import { executionHostIdForStructuredTarget } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { readRuntimeStatuses } from '@/store/slices/runtime-status/views/runtime-status-owner'
import type { RuntimeClientTarget } from '../../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import { setStructuredSessionSelectionOption } from '@/lib/agent-session/launch/structured-agent-session-launch-options'
import { holdStructuredLaunchAccount } from '@/lib/agent-session/launch/structured-agent-session-launch-account'
import {
  getStructuredLaunchStateBySessionId,
  subscribeStructuredAgentLaunchStatus
} from '@/lib/agent-session/launch/structured-agent-session-launch-state-store'
import { agentSessionWriteFailureText } from '../../../messages/notices/agent-session-write-notice-text'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { projectAgentAccountChoice } from '../../../../../../../shared/agent-launch/choices/project-agent-launch-defaults'
import { findLaunchProjectRepo } from '@/runtime/agent-launch-settings/use-host-agent-launch-preferences'
import { worktreeLaunchWorkspace } from '@/lib/agent-session/launch/routing/agent-launch-route-input'
import { replaceUnstartedChatAgent } from '@/lib/agent-session/launch/replace-unstarted-chat-agent'
import {
  rememberLastKnownChatSelection,
  resolveStructuredChatAccountChoice
} from '@/runtime/native-chat/session-identity/last-known-chat-selection'

/** The account a chat runs on, as the composer shows and changes it. */
export type NativeChatAccountControl = {
  /** The host whose accounts the chat chooses from. */
  target: RuntimeClientTarget
  /** The chat's own account; absent follows the host's selection. */
  choice: string | undefined
  /** True while an existing chat with no cached account awaits its first authoritative host read. */
  loading?: true
  /** Absent once the chat has started: a running chat keeps the account it launched on. */
  choose?: (choice: string) => void
  /** Present once the chat has started on a host that continues it on another agent or account. */
  agentSwitch?: NativeChatAgentSwitch
}

/** "Continue with": the started chat's move to another agent or account, in place. */
export type NativeChatAgentSwitch = {
  /** The agent the chat runs on now. */
  agent: string
  /** The agents this host runs chats for, the current one included. */
  agents: readonly string[]
  /** A turn is running or waiting on the person: the host refuses unless it stops the turn. */
  busy: boolean
  /** `turnRunning`: the host refused only because a turn runs, so the caller offers Stop and switch. */
  switchTo: (
    target: AgentSessionAgentSwitchTarget,
    stopRunning?: boolean
  ) => Promise<NativeChatSwitchOutcome>
  /** The chat's Stop, for a pick that moves the chat without a switch (Antigravity's selection). */
  stop?: () => Promise<unknown>
  /** The chat hasn't started: a pick opens a fresh chat on that agent, and Codex can't pin an account. */
  unstarted?: true
}

export type NativeChatSwitchOutcome = 'switched' | 'failed' | 'turnRunning'

/** Present for an agent and host that run a chat on an account of its own. */
export function useStructuredChatAccount(args: {
  agent: string
  sessionId: string
  target: RuntimeClientTarget
  fence: number | null
  /** The host's last statement of the chat's account and whether it ever started. */
  hostChoice: string | undefined
  /** The host status feed's live account choice (updates ahead of async options reads). */
  hostStatusChoice?: string | undefined
  optionsAnswerPresent?: boolean
  sessionNeverStarted: boolean | undefined
  /** A turn is running or waiting on an answer. */
  turnRunning?: boolean
  /** The chat's Stop, which "Stop and switch" presses before it switches. */
  stopTurn?: () => Promise<unknown>
  reread: () => void
}): NativeChatAccountControl | undefined {
  const t = useTranslate()
  const { agent, sessionId, target, fence, reread } = args
  // A pick before create lives on the launch intent, so a remounted composer still shows it.
  const held = useSyncExternalStore(
    subscribeStructuredAgentLaunchStatus,
    () => getStructuredLaunchStateBySessionId(sessionId)?.intent.accountChoice
  )
  // Until a pick, a new chat shows the project's account, which it launches on; a fork keeps its source's.
  // Only a chat still waiting to be created is a new one; a started chat loading has no fence either.
  const launching = useSyncExternalStore(
    subscribeStructuredAgentLaunchStatus,
    () =>
      getStructuredLaunchStateBySessionId(sessionId)?.intent.createPrepared !== true &&
      getStructuredLaunchStateBySessionId(sessionId) !== undefined
  )
  const projectChoice = useAppStoreKey('repos', (repos) => {
    const intent = getStructuredLaunchStateBySessionId(sessionId)?.intent
    return intent && !intent.params.forkFrom
      ? projectAgentAccountChoice(
          findLaunchProjectRepo(
            { repos },
            worktreeLaunchWorkspace(intent.worktreeId),
            intent.executionHostId
          ),
          agent
        )
      : undefined
  })
  const capability = useStructuredAgentSessionHostCapabilityState(
    target,
    AGENT_SESSION_CHAT_ACCOUNT_RUNTIME_CAPABILITY
  )
  const switchCapability = useStructuredAgentSessionHostCapabilityState(
    target,
    AGENT_SESSION_AGENT_SWITCH_RUNTIME_CAPABILITY
  )
  useHostStructuredAgentsVersion()
  // "Stop and switch" waits here for the stopped turn to end; the host switches only a chat at rest.
  const afterStop = useRef<{
    next: AgentSessionAgentSwitchTarget
    done: (outcome: NativeChatSwitchOutcome) => void
  } | null>(null)
  const switchNow = useRef<
    (next: AgentSessionAgentSwitchTarget, stopping?: boolean) => Promise<NativeChatSwitchOutcome>
  >(async () => 'failed')
  const running = useRef(args.turnRunning === true)
  const runPending = (): void => {
    const pending = afterStop.current
    if (!pending || running.current) {
      return
    }
    afterStop.current = null
    void switchNow.current(pending.next, true).then(pending.done, () => pending.done('failed'))
  }
  useEffect(() => {
    running.current = args.turnRunning === true
    runPending()
  }, [args.turnRunning])
  const [optimisticAccount, setOptimisticAccount] = useState<{
    sessionId: string
    agent: string
    choice: string | undefined
    baselineHostChoice: string | undefined
    baselineStatusChoice: string | undefined
  } | null>(null)
  const optimisticValid =
    optimisticAccount !== null &&
    optimisticAccount.sessionId === sessionId &&
    optimisticAccount.agent === agent &&
    optimisticAccount.baselineHostChoice === args.hostChoice &&
    optimisticAccount.baselineStatusChoice === args.hostStatusChoice
  const resolved = resolveStructuredChatAccountChoice({
    target,
    sessionId,
    agent,
    launching,
    hostChoice: args.hostChoice,
    hostStatusChoice: args.hostStatusChoice,
    optionsAnswerPresent: args.optionsAnswerPresent === true
  })
  const accountResolved = optimisticValid || resolved.resolved
  const activeHostChoice = optimisticValid ? optimisticAccount.choice : resolved.choice
  const ownsAccount = agentSupportsChatAccountChoice(agent) && capability === 'supported'
  // A created chat that never ran still picks its account through the option, as before.
  const switchFence =
    switchCapability === 'supported' && args.sessionNeverStarted !== true ? fence : null
  useLayoutEffect(() => {
    // Read at a stopped turn's end, so it switches on the fence the chat has by then.
    switchNow.current = async (next, stopping) => {
      if (switchFence === null) {
        return 'failed'
      }
      const outcome = await switchStructuredAgentSessionAgent(target, sessionId, switchFence, next)
      if (outcome.kind === 'accepted') {
        const nextChoice =
          next.accountChoice === undefined || next.accountChoice === AGENT_CHAT_HOST_ACCOUNT
            ? undefined
            : next.accountChoice
        rememberLastKnownChatSelection(target, sessionId, {
          agent: next.agent,
          accountChoice: nextChoice ?? null
        })
        if (next.agent === agent) {
          setOptimisticAccount({
            sessionId,
            agent,
            choice: nextChoice,
            baselineHostChoice: args.hostChoice,
            baselineStatusChoice: args.hostStatusChoice
          })
        }
      }
      reread()
      if (outcome.kind === 'accepted') {
        return 'switched'
      }
      // A turn this client hadn't seen yet: the menu asks to stop it rather than toasting.
      if (outcome.turnRunning && !stopping && args.stopTurn) {
        return 'turnRunning'
      }
      toast.error(outcome.text)
      return 'failed'
    }
  })
  const beforeCreate = fence === null
  // A chat that hasn't started gets the same menu; the host only continues a chat that ran.
  const unstarted = (beforeCreate && launching) || args.sessionNeverStarted === true
  if (!ownsAccount && switchFence === null && !unstarted) {
    return undefined
  }
  const choose = async (choice: string): Promise<void> => {
    if (beforeCreate) {
      holdStructuredLaunchAccount(sessionId, choice)
      return
    }
    const outcome = await setStructuredSessionSelectionOption(
      target,
      sessionId,
      fence,
      AGENT_CHAT_ACCOUNT_OPTION_ID,
      choice
    )
    if (outcome.kind === 'accepted') {
      const nextChoice = choice === AGENT_CHAT_HOST_ACCOUNT ? undefined : choice
      rememberLastKnownChatSelection(target, sessionId, {
        agent,
        accountChoice: nextChoice ?? null
      })
      setOptimisticAccount({
        sessionId,
        agent,
        choice: nextChoice,
        baselineHostChoice: args.hostChoice,
        baselineStatusChoice: args.hostStatusChoice
      })
    } else {
      const failure = 'failure' in outcome ? outcome.failure : undefined
      toast.error(
        failure
          ? agentSessionWriteFailureText(failure, 'option')
          : t('components.native-chat.account.changeFailed', "Couldn't change the account.")
      )
    }
    reread()
  }
  const switchUnstarted = async (
    next: AgentSessionAgentSwitchTarget
  ): Promise<NativeChatSwitchOutcome> => {
    if (next.agent === agent && ownsAccount) {
      await choose(next.accountChoice ?? AGENT_CHAT_HOST_ACCOUNT)
      return 'switched'
    }
    return next.agent === agent ||
      replaceUnstartedChatAgent({
        sessionId,
        agent: next.agent,
        accountChoice: next.accountChoice
      })
      ? 'switched'
      : 'failed'
  }
  const switchTo = async (
    next: AgentSessionAgentSwitchTarget,
    stopRunning?: boolean
  ): Promise<NativeChatSwitchOutcome> => {
    if (unstarted) {
      return switchUnstarted(next)
    }
    if (!stopRunning || !args.stopTurn) {
      return switchNow.current(next)
    }
    if (!args.turnRunning) {
      // The host saw a turn this client didn't: stop it, then switch.
      await args.stopTurn().catch(() => null)
      return switchNow.current(next, true)
    }
    afterStop.current?.done('failed')
    // Waiting before the Stop is sent, so a turn that ends first still switches.
    const switched = new Promise<NativeChatSwitchOutcome>((done) => {
      afterStop.current = { next, done }
    })
    const pending = afterStop.current
    const stopped = await args.stopTurn().catch(() => null)
    if (stopped === null && afterStop.current === pending) {
      // Nothing was stopped: drop the wait rather than switch at some later turn's end.
      afterStop.current = null
      pending?.done('failed')
    }
    runPending()
    return switched
  }
  return {
    target,
    choice: launching ? (held ?? projectChoice) : activeHostChoice,
    ...(!accountResolved ? { loading: true as const } : {}),
    ...(ownsAccount && (launching || args.sessionNeverStarted === true)
      ? { choose: (choice: string) => void choose(choice) }
      : {}),
    ...(switchFence !== null || unstarted
      ? {
          agentSwitch: {
            agent,
            agents: chatProviderAgents(
              executionHostIdForStructuredTarget(target),
              readRuntimeStatuses()
            ),
            busy: args.turnRunning === true,
            switchTo,
            ...(args.stopTurn ? { stop: args.stopTurn } : {}),
            ...(unstarted ? { unstarted: true as const } : {})
          }
        }
      : {})
  }
}
