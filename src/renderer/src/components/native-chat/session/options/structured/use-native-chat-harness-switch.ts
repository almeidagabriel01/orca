import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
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
import type { NativeChatComposerTargetSelection } from '@/store/native-chat/drafts/native-chat-composer-draft-storage'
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
import {
  readNativeChatComposerDraft,
  setNativeChatComposerTargetSelection,
  subscribeToNativeChatComposerDraft
} from '@/store/native-chat/drafts/native-chat-composer-draft-store'
import { structuredAgentSessionDraftScopeKey } from '@/store/native-chat/drafts/native-chat-draft-scope'
import {
  queuedAgentSwitch,
  type QueuedMessageCard
} from '../../../../../../../shared/agent-session/view/structured-agent-session-queued-cards'

export type { NativeChatHarnessSwitchControl }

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
  // Unreleased or unsupported, nothing reads a pick, so typing never wakes this hook.
  const watchesPick = supported && released
  const subscribe = useCallback(
    (listener: () => void) =>
      watchesPick ? subscribeToNativeChatComposerDraft(scopeKey, listener) : () => {},
    [scopeKey, watchesPick]
  )
  const picked = useSyncExternalStore(subscribe, () =>
    watchesPick ? readNativeChatComposerDraft(scopeKey).targetSelection : undefined
  )

  const [optimistic, setOptimistic] = useState<OptimisticHarnessSwitchState | null>(null)
  const requestSeqRef = useRef(0)
  const activeScopeRef = useRef(scopeKey)
  const latestHostStagedRef = useRef(stagedTargetSelection)
  useEffect(() => {
    activeScopeRef.current = scopeKey
    requestSeqRef.current += 1
  }, [scopeKey])
  useEffect(() => {
    latestHostStagedRef.current = stagedTargetSelection
  }, [stagedTargetSelection])
  const optimisticValid =
    optimistic !== null &&
    optimistic.scopeKey === scopeKey &&
    optimistic.fromAgent === activeAgent &&
    (optimistic.pending ||
      structuredTargetSelectionsEqual(
        stagedTargetSelection ?? undefined,
        optimistic.settledHostBaseline ?? undefined
      ))
  if (optimistic !== null && !optimisticValid) {
    setOptimistic(null)
  }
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

  const stage = useCallback(
    async (pick: NativeChatComposerTargetSelection | undefined): Promise<boolean> => {
      if (!transportEnabled || !isAgentSessionProviderSwitchReleased()) {
        return false
      }
      const previousPicked = readNativeChatComposerDraft(scopeKey).targetSelection
      const nextDraft = pick && { ...pick, pickedFromAgent: activeAgent }
      if (!setNativeChatComposerTargetSelection(scopeKey, nextDraft)) {
        return false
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
      const seq = ++requestSeqRef.current
      const callScope = scopeKey
      setOptimistic({
        scopeKey: callScope,
        fromAgent: activeAgent,
        target: nextDraft ?? null,
        pending: true
      })
      const nextTargetSelection = pick ? sendableTargetSelection(pick) : null
      const accepted = await setStructuredSessionStagedTarget({
        target,
        sessionId,
        fence,
        targetSelection: nextTargetSelection
      })
      if (requestSeqRef.current !== seq || activeScopeRef.current !== callScope) {
        return accepted
      }
      if (!accepted) {
        setOptimistic(null)
        setNativeChatComposerTargetSelection(callScope, previousPicked)
        return false
      }
      remember()
      const hostNow = latestHostStagedRef.current
      setOptimistic(
        hostNow !== undefined &&
          structuredTargetSelectionsEqual(hostNow ?? undefined, nextTargetSelection ?? undefined)
          ? null
          : {
              scopeKey: callScope,
              fromAgent: activeAgent,
              target: nextDraft ?? null,
              pending: false,
              settledHostBaseline: hostNow ?? null
            }
      )
      return true
    },
    [activeAgent, fence, scopeKey, sessionId, stagedTargetSupported, target, transportEnabled]
  )

  const switchTo = useCallback(
    async (
      agent: string,
      options?: Readonly<Record<string, string>>,
      modelLabel?: string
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
            }
      )
    },
    [activeAgent, current, stage, unavailable]
  )
  const chooseAccount = useCallback(
    async (agent: string, accountChoice: string): Promise<boolean> => {
      const kept = current?.agent === agent ? current : undefined
      return stage({
        ...(kept ? sendableTargetSelection(kept) : { agent }),
        ...(kept?.modelLabel ? { modelLabel: kept.modelLabel } : {}),
        accountChoice
      })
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
      switching: false,
      ...chat,
      switchTo,
      chooseAccount: accountLock() ? undefined : chooseAccount,
      accountLock,
      ...(transportEnabled && released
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
