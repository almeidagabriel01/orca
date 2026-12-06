import type { AiVaultSession } from '../../../../../../shared/ai-vault/contracts/ai-vault-types'
import type { AiVaultSessionRowChatActions } from '../session-actions/ai-vault-session-chat-action'
import type { AiVaultResumeHere } from '../session-actions/ai-vault-session-resume-here'
import type { AiVaultListRow } from './AiVaultVirtualRow'
import type { AiVaultSessionListGroup } from './ai-vault-session-filters'

export function buildAiVaultListRows(
  groups: readonly AiVaultSessionListGroup[],
  collapsedGroups: ReadonlySet<string>
): AiVaultListRow[] {
  const rows: AiVaultListRow[] = []
  for (const sessionGroup of groups) {
    const label = sessionGroup.label
    if (label !== null) {
      rows.push({ type: 'group', group: { ...sessionGroup, label } })
    }
    if (label === null || !collapsedGroups.has(sessionGroup.key)) {
      for (const session of sessionGroup.sessions) {
        rows.push({ type: 'session', groupKey: sessionGroup.key, session })
      }
    }
  }
  return rows
}

type AlongsideHandlers = {
  onJumpToOriginalPane: (session: AiVaultSession) => void
  onResume: (session: AiVaultSession, worktreeId: string) => void
  onResumeInNewChat: (session: AiVaultSession, worktreeId: string) => void
}

// Reuse the row actions so alongside picks keep their normal ownership checks.
export function pickAiVaultSessionAlongside(
  session: AiVaultSession,
  actions: AiVaultSessionRowChatActions,
  here: AiVaultResumeHere,
  handlers: AlongsideHandlers
): 'done' | 'preview' {
  if (actions.canJumpToOriginalPane) {
    handlers.onJumpToOriginalPane(session)
  } else if (session.structuredSession && actions.resumeWorktreeId) {
    handlers.onResume(session, actions.resumeWorktreeId)
  } else if (actions.resumeInNewChatWorkspaceId) {
    handlers.onResumeInNewChat(session, actions.resumeInNewChatWorkspaceId)
  } else {
    return 'preview'
  }
  here.dismiss()
  return 'done'
}
