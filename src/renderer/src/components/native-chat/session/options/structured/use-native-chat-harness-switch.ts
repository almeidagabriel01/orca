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
  switchFailureText,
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

type DraftPick = ReturnType<typeof readNativeChatComposerTargetSelection>
type Pick = NonNullable<DraftPick>
type Fence = number | null
type PickStamp = { watermark: Fence; providerFence: Fence }
type OptState = OptimisticHarnessSwitchState & { fromWatermark: Fence; anchor: object }

// Newer requests may still hold a rejected or cleared pick as their rollback target.
const discardedPicks = new WeakMap<Pick, DraftPick>()
const pickOrigin = new WeakMap<Pick, Pick>()
const pickedAtFence = new WeakMap<Pick, PickStamp>()
const optimisticAnchors = new WeakMap<object, number>()
const pickId = (p: DraftPick): DraftPick => (p ? (pickOrigin.get(p) ?? p) : undefined)
const stampOf = (p: DraftPick) => (p ? pickedAtFence.get(p) : undefined)
const pickWatermarkOf = (p: DraftPick): Fence => stampOf(p)?.watermark ?? p?.pickedAtFence ?? null
const pickProviderFenceOf = (p: DraftPick): Fence =>
  stampOf(p)?.providerFence ?? p?.pickedAtProviderFence ?? null

function retainedPick(pick: DraftPick): DraftPick {
  let current = pick
  for (let id = pickId(current); id && discardedPicks.has(id); id = pickId(current)) {
    current = discardedPicks.get(id)
  }
  return current
}

function discardPick(scopeKey: string, rejected: DraftPick, previous?: DraftPick): void {
  const id = pickId(rejected)
  if (id) {
    if (discardedPicks.has(id)) {
      return
    }
    discardedPicks.set(id, previous)
  }
  if (pickId(readNativeChatComposerDraft(scopeKey).targetSelection) === id) {
    setNativeChatComposerTargetSelection(scopeKey, retainedPick(previous))
  }
}

function confirmClear(scopeKey: string, hostId: string, previous: DraftPick): void {
  const cleared = retainedPick(previous)
  if (cleared && (!cleared.pickedOnHost || cleared.pickedOnHost === hostId)) {
    discardPick(scopeKey, cleared)
  }
}

function useHarnessSwitchRequests(key: string, activeAgent: string, fence: Fence, wm: Fence) {
  const requests = useRef({ key, watermark: wm, latest: 0, lastClear: 0 })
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
    return () => ((mounted.current = false), clearFailure())
  }, [key, clearFailure])
  useLayoutEffect(() => {
    // Activity reconnects effects when the same chat is shown again.
    const prev = requests.current
    if (prev.key !== key || (prev.watermark !== null && fence !== null && fence > prev.watermark)) {
      requests.current = { key, watermark: wm, latest: prev.latest + 1, lastClear: 0 }
    } else if (prev.watermark === null && fence !== null) {
      prev.watermark = fence
    }
  }, [key, fence, wm])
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
  const trackRequest = useCallback((clearing: boolean, watermark: number | null) => {
    const seq = ++requests.current.latest
    requests.current.watermark = watermark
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
  providerSwitchFence?: number | null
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
    providerSwitchFence,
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

  const switchFence = providerSwitchFence ?? null
  const pickWatermark =
    switchFence === null ? (fence ?? null) : Math.max(switchFence, fence ?? switchFence)
  const [optimistic, setOptimistic] = useState<OptState | null>(null)
  const reqKey = JSON.stringify([scopeKey, hostId, activeAgent])
  const req = useHarnessSwitchRequests(reqKey, activeAgent, switchFence, pickWatermark)
  const { trackRequest, beginSwitch } = req
  const latestHostStagedRef = useRef(stagedTargetSelection)
  const optimisticValid =
    optimistic !== null &&
    optimistic.scopeKey === scopeKey &&
    optimistic.hostId === hostId &&
    optimistic.fromAgent === activeAgent &&
    (switchFence === null ||
      switchFence <=
        (optimistic.fromWatermark ??
          optimisticAnchors.get(optimistic.anchor) ??
          (optimistic.target ? pickWatermarkOf(optimistic.target) : null) ??
          Infinity)) &&
    (optimistic.pending ||
      structuredTargetSelectionsEqual(
        stagedTargetSelection ?? undefined,
        optimistic.settledHostBaseline ?? undefined
      ))
  useEffect(() => {
    latestHostStagedRef.current = stagedTargetSelection
    if (optimistic && !optimisticValid) {
      setOptimistic((cur) => (cur === optimistic ? null : cur))
    } else if (optimistic && switchFence !== null && optimistic.fromWatermark === null) {
      const a = optimistic.anchor
      optimisticAnchors.set(a, optimisticAnchors.get(a) ?? switchFence)
    }
  }, [stagedTargetSelection, optimistic, optimisticValid, switchFence])
  const activeOptimistic = optimisticValid ? optimistic : null

  const staleForFence = switchFence !== null && (pickWatermarkOf(picked) ?? Infinity) < switchFence
  const behindPick =
    switchFence !== null && (pickProviderFenceOf(picked) ?? -Infinity) > switchFence
  useEffect(() => {
    if (!watchesPick || !picked || behindPick) {
      return
    }
    if (
      picked.agent === activeAgent ||
      picked.pickedFromAgent !== activeAgent ||
      staleForFence ||
      (stagedTargetSupported && stagedTargetSelection === null && !activeOptimistic)
    ) {
      if (readNativeChatComposerDraft(scopeKey).targetSelection === picked) {
        setNativeChatComposerTargetSelection(scopeKey, undefined)
      }
      return
    }
    if (switchFence !== null && (pickProviderFenceOf(picked) ?? -Infinity) < switchFence) {
      const watermark = pickWatermarkOf(picked) ?? switchFence
      pickedAtFence.set(picked, { watermark, providerFence: switchFence })
      const diff =
        picked.pickedAtFence !== watermark || picked.pickedAtProviderFence !== switchFence
      if (diff && readNativeChatComposerDraft(scopeKey).targetSelection === picked) {
        const next = { ...picked, pickedAtFence: watermark, pickedAtProviderFence: switchFence }
        pickOrigin.set(next, pickId(picked)!)
        setNativeChatComposerTargetSelection(scopeKey, next)
      }
    }
  }, [
    activeAgent,
    activeOptimistic,
    behindPick,
    picked,
    switchFence,
    scopeKey,
    stagedTargetSelection,
    stagedTargetSupported,
    staleForFence,
    watchesPick
  ])

  const effectivePicked = staleForFence ? undefined : picked
  const staged = behindPick ? undefined : stagedTargetSelection
  const current = useMemo(
    () =>
      resolveHarnessSwitchCurrent({
        activeAgent,
        picked: effectivePicked,
        activeOptimistic,
        stagedTargetSelection: staged,
        stagedTargetSupported,
        accountLock: accountLock()
      }),
    [activeAgent, effectivePicked, activeOptimistic, staged, stagedTargetSupported, accountLock]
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
      const nextDraft = pick && {
        ...pick,
        pickedOnHost: hostId,
        pickedFromAgent: activeAgent,
        ...(pickWatermark !== null ? { pickedAtFence: pickWatermark } : {}),
        ...(switchFence !== null ? { pickedAtProviderFence: switchFence } : {})
      }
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
      const request = trackRequest(!nextDraft, pickWatermark)
      const pendingSwitch = {
        scopeKey,
        hostId,
        fromAgent: activeAgent,
        fromWatermark: pickWatermark,
        anchor: {},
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
      pickWatermark,
      switchFence,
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
