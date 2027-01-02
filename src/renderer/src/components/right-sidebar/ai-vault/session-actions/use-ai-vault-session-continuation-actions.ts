import { useCallback, useRef, useState } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import {
  notifyAiVaultSessionNoContinuationContext,
  notifyAiVaultSessionPreparationFailure,
  resolveAiVaultSessionLaunchTargetOrNotify
} from '@/lib/agent-session/resume/history/ai-vault-session-launch-feedback'
import { historySessionInCurrentFolder } from '@/lib/agent-session/resume/history/confirm-old-folder-resume'
import { loadHostPreparedAiVaultContinuation } from './ai-vault-session-continuation'
import { resolveAiVaultTargetWorkspacePath } from '@/lib/agent-session/resume/history/ai-vault-session-launch-target'
import { aiVaultResumeSessionForWorkspace } from '@/lib/agent-session/resume/history/ai-vault-session-other-machine'
import { prepareAiVaultSessionContinuation } from '#shared/ai-vault/resume/ai-vault-session-continuation'
import { isHostPreparedAiVaultHandoff } from '#shared/ai-vault/contracts/ai-vault-session-handoff'
import type { AiVaultSession } from '#shared/ai-vault/contracts/ai-vault-types'
import type { Worktree } from '#shared/worktree/types'
import type { AiVaultSessionResumeTargetState } from '@/lib/agent-session/resume/history/ai-vault-session-resume'
import type { AgentSessionContinuationRequest } from '#shared/agent-session/conversation-context/agent-session-continuation'

const prepareContinuation = async (
  target: Parameters<typeof loadHostPreparedAiVaultContinuation>[0]
): Promise<AgentSessionContinuationRequest | null> =>
  isHostPreparedAiVaultHandoff(target.session)
    ? loadHostPreparedAiVaultContinuation(target)
    : prepareAiVaultSessionContinuation(target)

/** Hand Off: the continuation dialog's request and the action that opens it. */
export function useAiVaultSessionContinuationActions({
  activeWorktree,
  activeWorktreeId,
  targetState
}: {
  activeWorktree: Worktree | null
  activeWorktreeId: string | null
  targetState: AiVaultSessionResumeTargetState
}) {
  // An open dialog whose request is null is still saving the conversation on its host.
  const [continuation, setContinuation] = useState<{
    request: AgentSessionContinuationRequest | null
    environmentKey?: string
  } | null>(null)
  // Only the latest Hand Off may fill or close the dialog.
  const continuationAttempt = useRef<object | null>(null)

  /** `environmentKey` preselects a hand-off destination; a synced copy hands off from its recording host. */
  const handleContinueInNewSession = useCallback(
    (row: AiVaultSession, targetWorktreeId: string, environmentKey?: string): void => {
      const session = aiVaultResumeSessionForWorkspace(row, targetState, targetWorktreeId)
      if (!session) {
        return
      }
      const targetId = resolveAiVaultSessionLaunchTargetOrNotify({
        sessionFilePath: session.filePath,
        sessionExecutionHostId: session.executionHostId,
        activeWorktreeId: activeWorktreeId ?? activeWorktree?.id ?? null,
        targetWorktreeId,
        targetState
      })
      if (!targetId) {
        return
      }

      const targetWorkspacePath = resolveAiVaultTargetWorkspacePath(
        targetState,
        targetId.worktreeId
      )
      if (!targetWorkspacePath) {
        toast.error(
          translate(
            'auto.components.right.sidebar.AiVaultPanel.openWorkspaceBeforeResuming',
            'Open a workspace before resuming a session.'
          )
        )
        return
      }
      // A copy's transcript exists only on its holder, so it hands off its preview.
      const target = {
        session: row.recordedOnOtherMachine ? { ...session, filePath: '' } : session,
        targetWorktreeId: targetId.worktreeId,
        targetWorkspacePath
      }
      const attempt = {}
      continuationAttempt.current = attempt
      if (row.recordedOnOtherMachine) {
        setContinuation({ request: prepareAiVaultSessionContinuation(target), environmentKey })
        return
      }
      setContinuation({ request: null, environmentKey })
      void historySessionInCurrentFolder(session)
        .then((current) => prepareContinuation({ ...target, session: current }))
        .then((request) => {
          if (continuationAttempt.current !== attempt) {
            return
          }
          if (request) {
            setContinuation({ request, environmentKey })
            return
          }
          setContinuation(null)
          notifyAiVaultSessionNoContinuationContext()
        })
        .catch((error: unknown) => {
          if (continuationAttempt.current === attempt) {
            setContinuation(null)
            notifyAiVaultSessionPreparationFailure(error, session.agent)
          }
        })
    },
    [activeWorktree?.id, activeWorktreeId, targetState]
  )

  const handleContinuationDialogOpenChange = useCallback((open: boolean): void => {
    if (!open) {
      continuationAttempt.current = null
      setContinuation(null)
    }
  }, [])

  return {
    handleContinueInNewSession,
    continuationOpen: continuation !== null,
    continuationRequest: continuation?.request ?? null,
    continuationEnvironmentKey: continuation?.environmentKey,
    handleContinuationDialogOpenChange
  }
}
