import { useCallback, useMemo, useRef, useState } from 'react'
import type { ComposerGroups } from './composer-groups'
import { structuredAgentSessionTargetForHost } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { useHostStructuredAgent } from '@/runtime/native-chat/agent-catalogs/use-host-structured-agent'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import { useCloudStartCheck } from '@/hooks/cloud-run/use-cloud-start-check'
import { useCloudCopyQuestion } from '@/hooks/cloud-run/use-cloud-copy-question'
import { confirmCloudStart } from '@/hooks/cloud-run/confirm-cloud-start'
import { requestCloudStartCheck } from '@/runtime/native-chat/requests/cloud-run-requests'
import { translate } from '@/i18n/i18n'
import { cloudStartBlocks } from '@/hooks/cloud-run/cloud-start-reading'
import { AGENT_SESSION_CLOUD_RUNS_RUNTIME_CAPABILITY } from '#shared/agent-session/capabilities/agent-session-runtime-capabilities'

const LOCAL_TARGET = { kind: 'local' } as const

/** "Claude Cloud" in Run on: a choice on top of the host that stays selected, which talks to the
 *  cloud and receives the result. */
export function useComposerCloudRun(
  groups: Pick<
    ComposerGroups,
    'composerTargetStore' | 'runtimeTargetSelection' | 'workspaceIdentityState'
  >
) {
  const {
    repoId,
    selectedRepoIsGit,
    selectedRepoConnectionId,
    selectedRepoExecutionHostId,
    selectedEphemeralVmRecipeId,
    isProjectGroupTarget
  } = groups.runtimeTargetSelection
  const { baseBranch } = groups.workspaceIdentityState
  // The pick is for one project on one host; `any` is a reopened form, until its project is known.
  const place = `${selectedRepoExecutionHostId}\n${repoId}`
  const [pickedFor, setPickedFor] = useState<string | null>(
    groups.composerTargetStore.initialRunInCloud ? 'any' : null
  )
  if (pickedFor === 'any' && repoId && selectedRepoExecutionHostId) {
    setPickedFor(place)
  }
  const setSelected = useCallback(
    (selected: boolean) => setPickedFor(selected ? place : null),
    [place]
  )
  const target = useMemo(
    () => structuredAgentSessionTargetForHost(selectedRepoExecutionHostId),
    [selectedRepoExecutionHostId]
  )
  const capability = useStructuredAgentSessionHostCapabilityState(
    target,
    AGENT_SESSION_CLOUD_RUNS_RUNTIME_CAPABILITY
  )
  // Listed only by a host that can run these chats: not over SSH, not on Windows.
  const listed = useHostStructuredAgent(target ?? LOCAL_TARGET, 'claude-cloud')
  const offered = Boolean(
    repoId &&
    target &&
    listed &&
    capability === 'supported' &&
    selectedRepoIsGit &&
    !selectedRepoConnectionId &&
    !isProjectGroupTarget
  )
  // Stays picked while a host stops offering it, or Create would run it here instead.
  const selected =
    (pickedFor === place || pickedFor === 'any') &&
    !selectedEphemeralVmRecipeId &&
    !isProjectGroupTarget
  const subject = useMemo(
    () =>
      selected && offered && target
        ? { target, repo: `id:${repoId}`, ...(baseBranch ? { baseBranch } : {}) }
        : null,
    [baseBranch, offered, repoId, selected, target]
  )
  const check = useCloudStartCheck(subject)
  const question = useCloudCopyQuestion()
  const confirming = useRef(false)
  const confirm = useCallback(async (): Promise<boolean> => {
    // A second Create while the first still asks must not start a second workspace.
    if (!subject || confirming.current) {
      return false
    }
    confirming.current = true
    try {
      return await confirmCloudStart(subject, check, question)
    } finally {
      confirming.current = false
    }
  }, [check, question, subject])
  /** The base can still change after the check, as a pasted pull request resolves. */
  const assertStartsFrom = useCallback(
    async (finalBase: string | undefined): Promise<void> => {
      if (!subject || finalBase === subject.baseBranch) {
        return
      }
      const result = await requestCloudStartCheck(subject.target, {
        repo: subject.repo,
        ...(finalBase ? { baseBranch: finalBase } : {})
      })
      const shown = check.result?.ok === false ? check.result.problem : null
      // The same notice the person already accepted stands for this base too.
      if (!result.ok && JSON.stringify(result.problem) !== JSON.stringify(shown)) {
        throw new Error(
          translate(
            'cloudRunStart.baseChanged',
            'The cloud can’t start from the final base branch. Pick it under Start from, read the notice and create again.'
          )
        )
      }
    },
    [check.result, subject]
  )
  const blocked =
    selected &&
    (!offered ||
      check.checking ||
      check.error !== null ||
      (check.result?.ok === false && cloudStartBlocks(check.result.problem)))
  return {
    offered,
    selected,
    setSelected,
    check,
    question,
    confirm,
    assertStartsFrom,
    blocked
  }
}

export type ComposerCloudRun = ReturnType<typeof useComposerCloudRun>
