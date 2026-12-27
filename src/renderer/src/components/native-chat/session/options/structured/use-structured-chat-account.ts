import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import {
  AGENT_CHAT_ACCOUNT_OPTION_ID,
  AGENT_CHAT_HOST_ACCOUNT,
  agentSwitchesChatAccount
} from '../../../../../../../shared/agent-launch/accounts/agent-chat-account-choice'
import {
  AGENT_SESSION_CHAT_ACCOUNT_RUNTIME_CAPABILITY,
  AGENT_SESSION_CODEX_CHAT_ACCOUNT_RUNTIME_CAPABILITY
} from '../../../../../../../shared/agent-session/lifecycle/operations/agent-session-create-capabilities'
import {
  AGENT_SESSION_AGENT_SWITCH_RUNTIME_CAPABILITY,
  type AgentSessionAgentSwitchTarget
} from '../../../../../../../shared/agent-session/conversation-context/agent-session-agent-switch'
import { switchStructuredAgentSessionAgent } from '@/runtime/native-chat/requests/structured-agent-session-switch-agent'
import type { RuntimeClientTarget } from '../../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import { setStructuredSessionSelectionOption } from '@/lib/agent-session/launch/structured-agent-session-launch-options'
import { holdStructuredLaunchAccount } from '@/lib/agent-session/launch/structured-agent-session-launch-account'
import {
  getStructuredLaunchStateBySessionId,
  subscribeStructuredAgentLaunchStatus
} from '@/lib/agent-session/launch/structured-agent-session-launch-state-store'
import { accountLockFor, type NativeChatAccountLock } from './native-chat-account-lock'
import { agentSessionWriteFailureText } from '@/lib/agent-session/failure-text/agent-session-write-notice-text'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { projectAgentAccountChoice } from '../../../../../../../shared/agent-launch/choices/project-agent-launch-defaults'
import { findLaunchProjectRepo } from '@/runtime/agent-launch-settings/use-host-agent-launch-preferences'
import { worktreeLaunchWorkspace } from '@/lib/agent-session/launch/routing/agent-launch-route-input'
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
  /** Present where the chat can move to another account in place. */
  accountSwitch?: NativeChatAccountSwitch
  /** Why the account can't be chosen now; absent where it can. */
  lock?: NativeChatAccountLock
}

/** The chat's move to another of its agent's accounts, in place. */
export type NativeChatAccountSwitch = {
  /** The agent whose accounts are offered. */
  agent: string
  /** A turn is running or waiting on the person: the host refuses unless it stops the turn. */
  busy: boolean
  /** `turnRunning`: the host refused only because a turn runs, so the caller offers Stop and switch. */
  switchTo: (
    target: AgentSessionAgentSwitchTarget,
    stopRunning?: boolean
  ) => Promise<NativeChatSwitchOutcome>
  /** The chat's Stop, for a pick that moves the chat without a switch (Antigravity's selection). */
  stop?: () => Promise<unknown>
}

export type NativeChatSwitchOutcome = 'switched' | 'failed' | 'turnRunning'

/** The chat's account: always named, and changeable where its agent and host allow it. */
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
}): NativeChatAccountControl {
  const t = useTranslate()
  const { agent, sessionId, target, fence, reread } = args
  // A pick before create lives on the launch intent, so a remounted composer still shows it.
  const held = useSyncExternalStore(subscribeStructuredAgentLaunchStatus, () => {
    const intent = getStructuredLaunchStateBySessionId(sessionId)?.intent
    return intent?.accountChoice ?? intent?.explicitLaunchOptions?.[AGENT_CHAT_ACCOUNT_OPTION_ID]
  })
  const creating = useSyncExternalStore(
    subscribeStructuredAgentLaunchStatus,
    () => getStructuredLaunchStateBySessionId(sessionId) !== undefined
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
    agent === 'codex'
      ? AGENT_SESSION_CODEX_CHAT_ACCOUNT_RUNTIME_CAPABILITY
      : AGENT_SESSION_CHAT_ACCOUNT_RUNTIME_CAPABILITY
  )
  const switchCapability = useStructuredAgentSessionHostCapabilityState(
    target,
    AGENT_SESSION_AGENT_SWITCH_RUNTIME_CAPABILITY
  )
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
  const picksAccount = agentSwitchesChatAccount(agent)
  const ownsAccount = picksAccount && capability === 'supported'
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
  const accountLock = accountLockFor(capability)
  const lock = !picksAccount
    ? undefined
    : unstarted
      ? accountLock
      : switchFence !== null
        ? undefined
        : beforeCreate
          ? 'notReady'
          : ownsAccount
            ? 'started'
            : accountLockFor(switchCapability)
  // Between the create's send and its answer the chat still runs on what its launch asked for.
  const fromLaunch = launching || (creating && !accountResolved)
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
    if (!ownsAccount) {
      return picksAccount ? 'failed' : 'switched'
    }
    await choose(next.accountChoice ?? AGENT_CHAT_HOST_ACCOUNT)
    return 'switched'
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
    choice: fromLaunch ? (held ?? projectChoice) : activeHostChoice,
    ...(picksAccount && !accountResolved && !fromLaunch ? { loading: true as const } : {}),
    ...(lock ? { lock } : {}),
    ...(switchFence !== null || unstarted
      ? {
          accountSwitch: {
            agent,
            busy: args.turnRunning === true,
            switchTo,
            ...(args.stopTurn ? { stop: args.stopTurn } : {})
          }
        }
      : {})
  }
}
