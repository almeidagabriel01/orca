import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import { toast } from 'sonner'
import type { AgentSessionWriteFailure } from '#shared/agent-session/failures/agent-session-write-failure'
import { translate } from '@/i18n/i18n'
import { agentSessionWriteFailureText } from '@/lib/agent-session/failure-text/agent-session-write-notice-text'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import { rememberChosenModel } from '@/lib/agent-session/options/native-chat-session-option-settings-write'
import { isAgentSessionProviderSwitchReleased } from '../../../../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch-release'
import {
  harnessSwitchModelLabel,
  structuredTargetSelectionsEqual,
  type StructuredAgentSessionStagedTargetSelection
} from '../../../../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import { AGENT_SESSION_STAGED_TARGET_SELECTION_CAPABILITY } from '../../../../../../../shared/agent-session/capabilities/agent-session-runtime-capabilities'
import { useTargetAccountLock } from './native-chat-account-lock'
import { useHarnessSwitchAvailability } from './use-harness-switch-availability'
import type { NativeChatHarnessSwitchControl } from './native-chat-harness-switch-control'
import {
  pickedSwitchSummary,
  resolveHarnessSwitchCurrent,
  sendableTargetSelection,
  setStructuredSessionStagedTarget,
  type OptimisticHarnessSwitchState
} from './native-chat-harness-switch-rpc'
import type { RuntimeClientTarget } from '../../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { NativeChatComposerTargetSelection } from '@/store/native-chat/drafts/native-chat-composer-draft-storage'
import {
  readNativeChatComposerDraft,
  readNativeChatComposerTargetSelection,
  setNativeChatComposerTargetSelection,
  subscribeToNativeChatComposerDraft
} from '@/store/native-chat/drafts/native-chat-composer-draft-store'
import { structuredAgentSessionDraftScopeKey } from '@/store/native-chat/drafts/native-chat-draft-scope'
import {
  queuedAgentSwitch,
  type QueuedMessageCard
} from '../../../../../../../shared/agent-session/view/structured-agent-session-queued-cards'

export type { NativeChatHarnessSwitchControl }

function switchFailureText(clearing: boolean, failure?: AgentSessionWriteFailure): string {
  if (clearing) {
    return failure?.kind === 'unconfirmed'
      ? translate(
          'components.native-chat.harnessSwitch.clearUnconfirmed',
          "Orca couldn't confirm the pending agent switch was cleared. Check the chat."
        )
      : translate(
          'components.native-chat.harnessSwitch.clearFailed',
          "The pending agent switch wasn't cleared."
        )
  }
  return failure
    ? agentSessionWriteFailureText(failure, 'option')
    : translate(
        'components.native-chat.harnessSwitch.saveFailed',
        "Couldn't save the agent switch. Try again."
      )
}

type DraftPick = ReturnType<typeof readNativeChatComposerTargetSelection>

// Newer requests may still hold a rejected or cleared pick as their rollback target.
const discardedPicks = new WeakMap<NonNullable<DraftPick>, DraftPick>()

function retainedPick(pick: DraftPick): DraftPick {
  let current = pick
  while (current && discardedPicks.has(current)) {
    current = discardedPicks.get(current)
  }
  return current
}

function discardPick(scopeKey: string, rejected: DraftPick, previous?: DraftPick): void {
  if (rejected) {
    if (discardedPicks.has(rejected)) {
      return
    }
    discardedPicks.set(rejected, previous)
  }
  if (readNativeChatComposerDraft(scopeKey).targetSelection === rejected) {
    setNativeChatComposerTargetSelection(scopeKey, retainedPick(previous))
  }
}

function confirmClear(scopeKey: string, hostId: string, previous: DraftPick): void {
  const cleared = retainedPick(previous)
  if (cleared && (!cleared.pickedOnHost || cleared.pickedOnHost === hostId)) {
    discardPick(scopeKey, cleared)
  }
}

function useHarnessSwitchRequests(scopeKey: string, hostId: string, activeAgent: string) {
  const requests = useRef({ scopeKey, hostId, activeAgent, latest: 0, lastClear: 0 })
  const mounted = useRef(false)
  const failureToast = useRef<string | number | null>(null)
  const clearFailure = useCallback(() => {
    if (failureToast.current !== null) {
      toast.dismiss(failureToast.current)
      failureToast.current = null
    }
  }, [])
  useLayoutEffect(() => {
    mounted.current = true
    // Activity reconnects effects when the same chat is shown again.
    const previous = requests.current
    if (
      previous.scopeKey !== scopeKey ||
      previous.hostId !== hostId ||
      previous.activeAgent !== activeAgent
    ) {
      requests.current = {
        scopeKey,
        hostId,
        activeAgent,
        latest: previous.latest + 1,
        lastClear: 0
      }
    }
    return () => {
      mounted.current = false
      clearFailure()
    }
  }, [scopeKey, hostId, activeAgent, clearFailure])
  const beginSwitch = useCallback(
    (agent: string, hasPick: boolean) => {
      clearFailure()
      return (failure?: AgentSessionWriteFailure) => {
        // A live setting write also clears the host pick, even when nothing is staged.
        if (mounted.current && (agent !== activeAgent || hasPick)) {
          failureToast.current = toast.error(switchFailureText(agent === activeAgent, failure))
        }
        return false
      }
    },
    [activeAgent, clearFailure]
  )
  const trackRequest = useCallback((clearing: boolean) => {
    const seq = ++requests.current.latest
    if (clearing) {
      requests.current.lastClear = seq
    }
    return {
      isLatest: () => requests.current.latest === seq,
      isLastClear: () => requests.current.lastClear === seq
    }
  }, [])
  return { trackRequest, beginSwitch }
}

export function useNativeChatHarnessSwitch(args: {
  sessionId: string
  target: RuntimeClientTarget
  activeAgent: string
  fence?: number | null
  stagedTargetSelection?: StructuredAgentSessionStagedTargetSelection | null
  worktreeId?: string
  transportEnabled: boolean
  queuedCards?: readonly QueuedMessageCard[]
  hidePendingSwitchNotice?: boolean
  onSwitched?: () => void
}): NativeChatHarnessSwitchControl | null {
  const {
    sessionId,
    target,
    activeAgent,
    fence,
    stagedTargetSelection,
    worktreeId,
    transportEnabled,
    queuedCards,
    hidePendingSwitchNotice
  } = args
  const { released, supported, unavailable } = useHarnessSwitchAvailability(target)
  const stagedTargetCapability = useStructuredAgentSessionHostCapabilityState(
    target.kind === 'local' ? null : target,
    AGENT_SESSION_STAGED_TARGET_SELECTION_CAPABILITY,
    true
  )
  const stagedTargetSupported =
    supported && (target.kind === 'local' || stagedTargetCapability === 'supported')
  const accountLock = useTargetAccountLock(target)
  // Why the draft: the pick must outlive remounts and restarts until a send carries it.
  const scopeKey = structuredAgentSessionDraftScopeKey(sessionId)
  const hostId = getRuntimeTargetHostId(target)
  // Unreleased or unsupported, nothing reads a pick, so typing never wakes this hook.
  const watchesPick = supported && released
  const subscribe = useCallback(
    (listener: () => void) =>
      watchesPick ? subscribeToNativeChatComposerDraft(scopeKey, listener) : () => {},
    [scopeKey, watchesPick]
  )
  const picked = useSyncExternalStore(subscribe, () =>
    watchesPick ? readNativeChatComposerTargetSelection(scopeKey, hostId) : undefined
  )

  const [optimistic, setOptimistic] = useState<OptimisticHarnessSwitchState | null>(null)
  const { trackRequest, beginSwitch } = useHarnessSwitchRequests(scopeKey, hostId, activeAgent)
  const latestHostStagedRef = useRef(stagedTargetSelection)
  const optimisticValid =
    optimistic !== null &&
    optimistic.scopeKey === scopeKey &&
    optimistic.hostId === hostId &&
    optimistic.fromAgent === activeAgent &&
    (optimistic.pending ||
      structuredTargetSelectionsEqual(
        stagedTargetSelection ?? undefined,
        optimistic.settledHostBaseline ?? undefined
      ))
  useEffect(() => {
    latestHostStagedRef.current = stagedTargetSelection
    if (optimistic && !optimisticValid) {
      setOptimistic(null)
    }
  }, [stagedTargetSelection, optimistic, optimisticValid])
  const activeOptimistic = optimisticValid ? optimistic : null

  useEffect(() => {
    if (!watchesPick || !picked) {
      return
    }
    const staleForAgent = picked.agent === activeAgent || picked.pickedFromAgent !== activeAgent
    const clearedByHost =
      stagedTargetSupported && stagedTargetSelection === null && !activeOptimistic
    if (
      (staleForAgent || clearedByHost) &&
      readNativeChatComposerDraft(scopeKey).targetSelection === picked
    ) {
      setNativeChatComposerTargetSelection(scopeKey, undefined)
    }
  }, [
    activeAgent,
    activeOptimistic,
    picked,
    scopeKey,
    stagedTargetSelection,
    stagedTargetSupported,
    watchesPick
  ])

  const current = useMemo(
    () =>
      resolveHarnessSwitchCurrent({
        activeAgent,
        picked,
        activeOptimistic,
        stagedTargetSelection,
        stagedTargetSupported,
        accountLock: accountLock()
      }),
    [
      activeAgent,
      picked,
      activeOptimistic,
      stagedTargetSelection,
      stagedTargetSupported,
      accountLock
    ]
  )
  const clearingPick = activeOptimistic?.clearingPick
  const hasPick = Boolean(current || clearingPick)
  const stage = useCallback(
    async (
      pick: NativeChatComposerTargetSelection | undefined,
      confirmedHomeSwitch?: boolean,
      announceFailure = true
    ): Promise<boolean> => {
      const announce = beginSwitch(pick?.agent ?? activeAgent, hasPick)
      const refuse: typeof announce = announceFailure ? announce : () => false
      if (!transportEnabled || !isAgentSessionProviderSwitchReleased()) {
        return refuse()
      }
      const previousPicked = readNativeChatComposerDraft(scopeKey).targetSelection
      const nextDraft = pick && { ...pick, pickedOnHost: hostId, pickedFromAgent: activeAgent }
      const clearingOtherHost =
        !nextDraft && previousPicked && !readNativeChatComposerTargetSelection(scopeKey, hostId)
      if (!clearingOtherHost && !setNativeChatComposerTargetSelection(scopeKey, nextDraft)) {
        return refuse()
      }
      const remember = () => {
        if (pick && pick.agent !== activeAgent) {
          rememberChosenModel(target, pick.agent, pick.options, sessionId)
        }
      }
      if (!stagedTargetSupported) {
        remember()
        return true
      }
      const request = trackRequest(!nextDraft)
      const pendingSwitch = {
        scopeKey,
        hostId,
        fromAgent: activeAgent,
        target: nextDraft ?? null,
        pending: true
      }
      const nextTargetSelection = nextDraft
        ? {
            ...sendableTargetSelection(nextDraft),
            ...(confirmedHomeSwitch && { confirmedHomeSwitch })
          }
        : null
      // Consecutive live choices can wait for the same clear. Only the latest applies.
      const sharedClear =
        !nextDraft && !previousPicked && clearingPick?.fence === fence ? clearingPick : undefined
      const result =
        sharedClear?.result ??
        setStructuredSessionStagedTarget({
          target,
          sessionId,
          fence,
          targetSelection: nextTargetSelection
        })
      const previous = previousPicked ?? clearingPick?.previous
      setOptimistic(
        !nextDraft && hasPick
          ? { ...pendingSwitch, clearingPick: { previous, fence, result } }
          : pendingSwitch
      )
      const failure = await result
      const latest = request.isLatest()
      // A rejected pick can still own the draft after navigation. An empty draft has no such identity.
      if (failure && (latest || nextDraft)) {
        discardPick(scopeKey, nextDraft, previous)
      } else if (!failure && !nextDraft && !clearingOtherHost) {
        confirmClear(scopeKey, hostId, previous)
      }
      if (!latest) {
        // A new agent pick supersedes the stage, but only a newer clear replaces the live options.
        return !failure && request.isLastClear()
      }
      if (failure) {
        setOptimistic(null)
        return refuse(failure)
      }
      remember()
      const hostNow = latestHostStagedRef.current
      setOptimistic(
        hostNow !== undefined &&
          structuredTargetSelectionsEqual(hostNow ?? undefined, nextTargetSelection ?? undefined)
          ? null
          : {
              ...pendingSwitch,
              pending: false,
              settledHostBaseline: hostNow ?? null
            }
      )
      return true
    },
    [
      activeAgent,
      beginSwitch,
      clearingPick,
      fence,
      hasPick,
      hostId,
      trackRequest,
      scopeKey,
      sessionId,
      stagedTargetSupported,
      target,
      transportEnabled
    ]
  )

  const switchTo = useCallback(
    async (
      agent: string,
      options?: Readonly<Record<string, string>>,
      modelLabel?: string,
      confirmedHomeSwitch?: boolean
    ): Promise<boolean> => {
      if (unavailable) {
        return agent === activeAgent
      }
      // Another model of the picked agent keeps the account picked for it.
      const accountChoice = current?.agent === agent ? current.accountChoice : undefined
      return stage(
        agent === activeAgent
          ? undefined
          : {
              agent,
              ...(options ? { options } : {}),
              ...(modelLabel ? { modelLabel } : {}),
              ...(accountChoice ? { accountChoice } : {})
            },
        confirmedHomeSwitch
      )
    },
    [activeAgent, current, stage, unavailable]
  )
  const chooseAccount = useCallback(
    async (
      agent: string,
      accountChoice: string,
      confirmedHomeSwitch?: boolean
    ): Promise<boolean> => {
      const kept = current?.agent === agent ? current : undefined
      return stage(
        {
          ...(kept ? sendableTargetSelection(kept) : { agent }),
          ...(kept?.modelLabel ? { modelLabel: kept.modelLabel } : {}),
          accountChoice
        },
        confirmedHomeSwitch,
        // The account menu tells its own failure.
        false
      )
    },
    [current, stage]
  )

  const queuedSwitchAgent = queuedCards ? (queuedAgentSwitch(queuedCards)?.agent ?? null) : null

  return useMemo(() => {
    const chat = { target, sessionId, ...(worktreeId ? { worktreeId } : {}) }
    if (unavailable) {
      return {
        activeAgent,
        pendingSwitch: null,
        selectedAgent: activeAgent,
        switching: false,
        ...chat,
        unavailable,
        switchTo,
        ...(hidePendingSwitchNotice ? { hidePendingSwitchNotice: true } : {})
      }
    }
    if (!supported) {
      return null
    }
    const sendReleased = transportEnabled && released
    return {
      activeAgent,
      pendingSwitch: current
        ? {
            ...pickedSwitchSummary(current),
            ...(current.changedBy?.via ? { changedVia: current.changedBy.via } : {})
          }
        : null,
      queuedSwitch: queuedSwitchAgent ? { agent: queuedSwitchAgent } : null,
      selectedAgent: current?.agent ?? activeAgent,
      clearingPick: Boolean(clearingPick),
      switching: false,
      ...chat,
      switchTo,
      chooseAccount: accountLock() ? undefined : chooseAccount,
      accountLock,
      ...(sendReleased
        ? {
            targetSelection: current ? sendableTargetSelection(current) : { agent: activeAgent }
          }
        : {}),
      ...(current
        ? {
            pickedTargetSelection: sendableTargetSelection(current),
            targetModelLabel:
              current.modelLabel ??
              (current.options?.model
                ? harnessSwitchModelLabel(current.agent, current.options.model)
                : undefined)
          }
        : {}),
      ...(hidePendingSwitchNotice ? { hidePendingSwitchNotice: true } : {})
    }
  }, [
    unavailable,
    supported,
    released,
    activeAgent,
    clearingPick,
    current,
    queuedSwitchAgent,
    target,
    sessionId,
    worktreeId,
    switchTo,
    chooseAccount,
    accountLock,
    transportEnabled,
    hidePendingSwitchNotice
  ])
}
