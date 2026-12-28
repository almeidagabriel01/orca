import {
  notifyAiVaultSessionPreparationFailure,
  resolveAiVaultSessionLaunchTargetOrNotify
} from '@/lib/agent-session/resume/history/ai-vault-session-launch-feedback'
import { beginAsyncClipboardCopy, copyClipboardText } from '@/lib/clipboard/copy-clipboard-text'
import { useCallback, useContext, useRef } from 'react'
import { toast } from 'sonner'
import { ConfirmationDialogContext } from '@/lib/confirmation/confirmation-dialog-context'
import {
  buildAiVaultResumeCopyCommandForWorktree,
  buildAiVaultResumeStartupForWorktree
} from '@/lib/agent-session/resume/history/ai-vault-resume-command'
import { launchAiVaultSessionAndReveal } from '@/lib/agent-session/resume/history/launch-ai-vault-session-and-reveal'
import { useAppStore } from '@/store/index'
import {
  dropDeletedRemoteResumeCwd,
  prepareAiVaultSessionForCopy,
  prepareAiVaultSessionForTerminalResume
} from '@/lib/agent-session/resume/history/ai-vault-session-resume-preparation'
import { translate } from '@/i18n/i18n'
import { describeAiVaultCliForkFailure, launchAiVaultCliFork } from './ai-vault-session-cli-fork'
import { activateAiVaultStructuredSession } from '@/lib/agent-session/open/activate-ai-vault-structured-session'
import { adoptsCliConversations } from '../../../../../../shared/agent-session/view/structured-agent-cli-conversation-adoption'

import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import { describeAiVaultResumeFailure } from '@/lib/agent-session/resume/history/ai-vault-resume-refusal'
import { resumeAiVaultSessionInNewChat } from '@/lib/agent-session/resume/history/ai-vault-session-resume-in-chat-launch'
import { aiVaultResumeSessionForWorkspace } from '@/lib/agent-session/resume/history/ai-vault-session-other-machine'
import { useAiVaultSessionContinuationActions } from './use-ai-vault-session-continuation-actions'
import {
  resolveAiVaultOwnershipRefusal,
  type AiVaultOwnershipRefusalOutcome
} from './ai-vault-session-owner-chat'
import type {
  AiVaultResumeCommandSession,
  AiVaultResumeStartup
} from '../../../../../../shared/ai-vault/resume/ai-vault-resume-startup'
import type {
  AiVaultAgent,
  AiVaultSession
} from '../../../../../../shared/ai-vault/contracts/ai-vault-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import type { AiVaultSessionResumeTargetState } from '@/lib/agent-session/resume/history/ai-vault-session-resume'

type AiVaultTerminalLaunchStartup = AiVaultResumeStartup &
  Pick<Parameters<typeof launchAiVaultSessionAndReveal>[0], 'aiVaultTitle'>

export function useAiVaultSessionLaunchActions({
  activeWorktree,
  activeWorktreeId,
  targetState,
  agentCmdOverrides
}: {
  activeWorktree: Worktree | null
  activeWorktreeId: string | null
  targetState: AiVaultSessionResumeTargetState
  agentCmdOverrides?: Partial<Record<AiVaultAgent, string | null>>
}) {
  const confirm = useContext(ConfirmationDialogContext)
  const continuation = useAiVaultSessionContinuationActions({
    activeWorktree,
    activeWorktreeId,
    targetState
  })

  const buildResumeCommand = useCallback(
    (session: AiVaultSession, worktreeId?: string | null): string =>
      buildAiVaultResumeCopyCommandForWorktree({
        state: useAppStore.getState(),
        worktreeId: worktreeId ?? activeWorktreeId ?? activeWorktree?.id ?? null,
        session,
        commandOverride: agentCmdOverrides?.[session.agent]
      }),
    [activeWorktree?.id, activeWorktreeId, agentCmdOverrides]
  )

  const buildResumeStartup = useCallback(
    (session: AiVaultResumeCommandSession, worktreeId?: string | null) =>
      buildAiVaultResumeStartupForWorktree({
        state: useAppStore.getState(),
        worktreeId: worktreeId ?? activeWorktreeId ?? activeWorktree?.id ?? null,
        session,
        commandOverride: agentCmdOverrides?.[session.agent]
      }),
    [activeWorktree?.id, activeWorktreeId, agentCmdOverrides]
  )

  const copyResumeCommand = useCallback(
    async (row: AiVaultSession, worktreeId?: string | null): Promise<void> => {
      const session = aiVaultResumeSessionForWorkspace(row, targetState, worktreeId)
      if (!session || session.structuredSession) {
        return
      }
      const isCurrent = beginAsyncClipboardCopy()
      let command: string
      try {
        const preparedSession = await prepareAiVaultSessionForCopy(
          session,
          agentCmdOverrides?.[session.agent]
        )
        if (!isCurrent()) {
          return
        }
        command = buildResumeCommand(preparedSession, worktreeId)
      } catch (error) {
        if (isCurrent()) {
          notifyAiVaultSessionPreparationFailure(error, session.agent)
        }
        return
      }
      await copyClipboardText({
        text: command,
        successMessage: translate(
          'auto.components.right.sidebar.AiVaultPanel.resumeCommandCopied',
          'Resume command copied'
        ),
        failureMessage: translate(
          'auto.components.settings.AgentSkillSetupPanel.failedToCopyCommand',
          'Failed to copy command.'
        )
      })
    },
    [agentCmdOverrides, buildResumeCommand, targetState]
  )

  const pendingResumes = useRef(new Set<string>())
  const launchInTerminal = useCallback(
    (
      session: AiVaultSession,
      targetWorktreeId: string | undefined,
      prepareStartup: (worktreeId: string) => Promise<AiVaultTerminalLaunchStartup>,
      describeFailure: (message: string) => string = (message) => message,
      resolveOwnerRefusal?: (error: unknown) => Promise<AiVaultOwnershipRefusalOutcome | null>
    ): void => {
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
      // Opening native chat in a new CLI forks a copy. Only resume requests share a launch.
      const pending = session.structuredSession ? null : pendingResumes.current
      const key = JSON.stringify([
        session.executionHostId,
        session.agent,
        session.id,
        targetId.worktreeId
      ])
      if (pending?.has(key)) {
        return
      }
      pending?.add(key)
      void prepareStartup(targetId.worktreeId)
        .then((startup) =>
          launchAiVaultSessionAndReveal(
            { agent: session.agent, worktreeId: targetId.worktreeId, ...startup },
            describeFailure
          )
        )
        .catch(async (error: unknown) => {
          const resolved = await resolveOwnerRefusal?.(error).catch(() => null)
          if (resolved?.kind === 'refused') {
            toast.error(resolved.message)
          } else if (!resolved) {
            notifyAiVaultSessionPreparationFailure(error, session.agent, describeFailure)
          }
        })
        .finally(() => pending?.delete(key))
    },
    [activeWorktree?.id, activeWorktreeId, targetState]
  )

  const handleResume = useCallback(
    (row: AiVaultSession, targetWorktreeId?: string): void => {
      const session = aiVaultResumeSessionForWorkspace(row, targetState, targetWorktreeId)
      if (!session) {
        return
      }
      if (session.structuredSession) {
        void activateAiVaultStructuredSession(session)
        return
      }
      launchInTerminal(
        session,
        targetWorktreeId,
        (worktreeId) =>
          prepareAiVaultSessionForTerminalResume(session)
            .then(dropDeletedRemoteResumeCwd)
            .then((preparedSession): AiVaultTerminalLaunchStartup => ({
              ...buildResumeStartup(preparedSession, worktreeId),
              aiVaultTitle: {
                title: session.title,
                ...(session.titleKind ? { kind: session.titleKind } : {})
              }
            })),
        (message) => describeAiVaultResumeFailure(new Error(message), session.agent),
        // The host's chat that holds the conversation opens instead of a refused terminal.
        (error) => resolveAiVaultOwnershipRefusal(session, error)
      )
    },
    [buildResumeStartup, launchInTerminal, targetState]
  )

  // Native chat keeps the conversation it owns; the terminal gets a copy (see the fork builder).
  const handleResumeInNewCli = useCallback(
    (session: AiVaultSession, targetWorktreeId: string): void => {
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
      void launchAiVaultCliFork({ session, worktreeId: targetId.worktreeId, confirm }).catch(
        (error: unknown) =>
          notifyAiVaultSessionPreparationFailure(
            error,
            session.agent,
            describeAiVaultCliForkFailure
          )
      )
    },
    [activeWorktree?.id, activeWorktreeId, confirm, targetState]
  )

  const handleResumeInNewChat = useCallback(
    (session: AiVaultSession, targetWorktreeId?: string): void => {
      if (!adoptsCliConversations(session.agent)) {
        return
      }
      const worktreeId = targetWorktreeId ?? activeWorktreeId ?? activeWorktree?.id ?? null
      if (!worktreeId) {
        toast.error(
          translate(
            'auto.components.right.sidebar.AiVaultPanel.openWorkspaceBeforeResuming',
            'Open a workspace before resuming a session.'
          )
        )
        return
      }
      void resumeAiVaultSessionInNewChat(
        session,
        session.agent,
        worktreeId,
        createNonSecureContextUuid()
      )
    },
    [activeWorktree?.id, activeWorktreeId]
  )

  return {
    buildResumeStartup,
    copyResumeCommand,
    handleResume,
    handleResumeInNewCli,
    handleResumeInNewChat,
    ...continuation
  }
}
