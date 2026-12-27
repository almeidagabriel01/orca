import { useCallback, useMemo, useRef, useState } from 'react'
import type { ComposerGroups } from './composer-groups'
import { structuredAgentSessionTargetForHost } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { useHostStructuredAgent } from '@/runtime/native-chat/agent-catalogs/use-host-structured-agent'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import { useCloudStartCheck } from '@/components/new-workspace/cloud-run/use-cloud-start-check'
import { useCloudCopyQuestion } from '@/components/new-workspace/cloud-run/use-cloud-copy-question'
import { confirmCloudStart } from '@/components/new-workspace/cloud-run/confirm-cloud-start'
import { cloudStartBlocks } from '@/components/new-workspace/cloud-run/cloud-start-reading'
import { AGENT_SESSION_CLOUD_RUNS_RUNTIME_CAPABILITY } from '../../../../shared/agent-session/capabilities/agent-session-runtime-capabilities'

const LOCAL_TARGET = { kind: 'local' } as const

/** "Claude Cloud" in Run on: a choice on top of the host that stays selected, which talks to the
 *  cloud and receives the result. */
export function useComposerCloudRun(
  groups: Pick<ComposerGroups, 'runtimeTargetSelection' | 'workspaceIdentityState'>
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
  const [picked, setPicked] = useState(false)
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
  const selected = picked && offered && !selectedEphemeralVmRecipeId
  const subject = useMemo(
    () =>
      selected && target
        ? { target, repo: `id:${repoId}`, ...(baseBranch ? { baseBranch } : {}) }
        : null,
    [baseBranch, repoId, selected, target]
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
  const blocked =
    selected &&
    (check.checking ||
      check.error !== null ||
      (check.result?.ok === false && cloudStartBlocks(check.result.problem)))
  return { offered, selected, setSelected: setPicked, check, question, confirm, blocked }
}

export type ComposerCloudRun = ReturnType<typeof useComposerCloudRun>
