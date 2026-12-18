import {
  notifyAiVaultSessionPreparationFailure,
  resolveAiVaultSessionLaunchTargetOrNotify
} from './ai-vault-session-launch-feedback'
import { copyClipboardText } from '@/lib/clipboard/copy-clipboard-text'
import { useCallback, useRef } from 'react'
import { toast } from 'sonner'
import {
  buildAiVaultResumeCopyCommandForWorktree,
  buildAiVaultResumeStartupForWorktree
} from '@/lib/agent-session/resume/history/ai-vault-resume-command'
import {
  assertAiVaultCopiedSessionLaunchAllowed,
  buildAiVaultCliForkStartupForWorktree,
  captureAiVaultCliForkOwner,
  readAiVaultCliForkLaunchSettings
} from '@/lib/agent-session/resume/history/ai-vault-session-fork-startup'
import { launchAiVaultSessionAndReveal } from '@/lib/agent-session/resume/history/launch-ai-vault-session-and-reveal'
import { useAppStore } from '@/store/index'
import {
  dropDeletedRemoteResumeCwd,
  prepareAiVaultSessionForFork,
  prepareAiVaultSessionForResume,
  prepareAiVaultSessionForTerminalResume
} from '@/lib/agent-session/resume/history/ai-vault-session-resume-preparation'
import { translate } from '@/i18n/i18n'
import { describeAiVaultCliForkFailure } from './ai-vault-session-cli-fork'
import { activateAiVaultStructuredSession } from '@/lib/agent-session/open/activate-ai-vault-structured-session'
import { adoptsCliConversations } from '../../../../../../shared/agent-session/view/structured-agent-cli-conversation-adoption'

import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import { describeAiVaultResumeFailure } from '@/lib/agent-session/resume/history/ai-vault-resume-refusal'
import { resumeAiVaultSessionInNewChat } from './ai-vault-session-resume-in-chat-launch'
import { aiVaultResumeSessionForWorkspace } from './ai-vault-session-other-machine'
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
import type { AiVaultSessionResumeTargetState } from './ai-vault-session-resume'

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
      let command: string
      try {
        const preparedSession = await prepareAiVaultSessionForResume(session)
        command = buildResumeCommand(preparedSession, worktreeId)
      } catch (error) {
        notifyAiVaultSessionPreparationFailure(error, session.agent)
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
    [buildResumeCommand, targetState]
  )

  const pendingResumes = useRef(new Set<string>())
  const launchInTerminal = useCallback(
    (
      session: AiVaultSession,
      targetWorktreeId: string | undefined,
      prepareStartup: (worktreeId: string) => Promise<AiVaultResumeStartup>,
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
            .then((preparedSession) => buildResumeStartup(preparedSession, worktreeId)),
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
      const prepareStartup = async (worktreeId: string): Promise<AiVaultResumeStartup> => {
        const owner = captureAiVaultCliForkOwner(session.executionHostId)
        const state = useAppStore.getState()
        assertAiVaultCopiedSessionLaunchAllowed({ state, worktreeId, session })
        const settings = await readAiVaultCliForkLaunchSettings({
          owner,
          localSettings: state.settings
        })
        const prepared = await prepareAiVaultSessionForFork(session)
        const target = await dropDeletedRemoteResumeCwd(prepared.session)
        const startup = buildAiVaultCliForkStartupForWorktree({
          state: useAppStore.getState(),
          worktreeId,
          session: target,
          copied: prepared.copied,
          owner,
          settings
        })
        if (!startup) {
          throw new Error(
            translate(
              'auto.components.right.sidebar.AiVaultPanel.resumeInNewCliUnavailable',
              'This session cannot be opened in the CLI.'
            )
          )
        }
        return startup
      }
      launchInTerminal(session, targetWorktreeId, prepareStartup, describeAiVaultCliForkFailure)
    },
    [launchInTerminal]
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
