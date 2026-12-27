// What a switch hands the next agent, and the marker row that shows it.

import {
  AGENT_SESSION_AGENT_SWITCH_PRESENTATION,
  MAX_AGENT_SESSION_AGENT_SWITCH_EXCERPT_CHARS,
  type AgentSessionAgentSwitchMark,
  type AgentSessionAgentSwitchTarget
} from '../../../../shared/agent-session/conversation-context/agent-session-agent-switch'
import { buildAgentSessionContinuationPrompt } from '../../../../shared/agent-session/conversation-context/agent-session-continuation'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { formatAgentTypeLabel } from '../../../../shared/agent-status/presentation/agent-type-label'
import type { AgentJournalPlainStatusItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { getAccountDisplayName } from '../../../../shared/agent-accounts/managed-account-display-names'
import { resolveAccountName } from '../../../../shared/agent-accounts/account-names'
import { NINE_ROUTER_ACCOUNT_CHOICE } from '../../../../shared/nine-router/nine-router-contract'
import { getClaudeProfileRouter } from '../../../claude-accounts/profiles/routing/claude-profile-installed-router'
import { writeAgentSessionContextSnapshot } from '../../conversation-context/agent-session-context-snapshots'
import type { AgentSessionAgentSwitch } from '../../../runtime/agent-session/records/agent-session-agent-switch-record'
import { structuredAgentRuntimeMetadata } from '../../../runtime/agent-session/installation/structured-agent-runtime-metadata'
import type { StructuredAgentSessionHost } from '../host/structured-agent-session-host'
import { cloudMoveNote } from './structured-agent-session-handoff-text'
import { isCloudChatAgent } from '#shared/agent-launch/cloud/cloud-chat-agent'
import type { StructuredAgentSessionMutationContext } from './structured-agent-session-mutation-context'

/** What another agent is handed: the prompt it reads first, and what the marker shows of it. */
export type AgentSwitchHandoff = {
  promptPath: string
  excerpt: string
  transcriptPath?: string
}

/** The login a Claude chat runs on: a saved account, the host's selection (null), or the
 *  system login, which has no saved row to name it. */
function accountLabel(provider: string, choice: string | null): string | undefined {
  if (choice === NINE_ROUTER_ACCOUNT_CHOICE) {
    return '9router'
  }
  const router = provider === 'claude' ? getClaudeProfileRouter() : undefined
  try {
    if (!router) {
      return undefined
    }
    const profile = router.chosenProfile(choice ?? undefined)
    const login = profile
      ? (router.accountLogin(profile.accountId) ?? router.savedAccount(profile.accountId))
      : router.systemDefaultLogin()
    return getAccountDisplayName({
      displayName: resolveAccountName(router.accountNames(), 'claude', {
        email: login?.email,
        organization: login?.organizationUuid
      }),
      email: login?.email
    })
  } catch {
    return undefined
  }
}

/** Read outside the chat's lane: the capture opens the conversation and writes the transcript. */
export async function prepareAgentSwitchHandoff(
  context: StructuredAgentSessionMutationContext,
  host: Pick<StructuredAgentSessionHost, 'continuationContext'>,
  sessionId: string,
  target: AgentSessionAgentSwitchTarget
): Promise<AgentSwitchHandoff | null> {
  const record = context.deps.store.getConversation(sessionId)
  if (!record || record.provider === target.agent) {
    return null
  }
  const session = await context.conversation(sessionId)
  const read = await host.continuationContext({
    sessionId,
    workspaceId: record.location.workspaceId,
    expectedCursor: session.journal.cursor()
  })
  if (read.status !== 'current') {
    // Another agent must not start without the chat; the switch is refused instead.
    throw new Error(`agent_switch_context_${read.status}`)
  }
  const capturedText = read.capturedText ?? ''
  const prompt = buildAgentSessionContinuationPrompt(
    {
      sourceAgent: isTuiAgent(record.provider) ? record.provider : null,
      sourceKind: 'chat',
      capturedText,
      // A cloud agent can't open a file on this computer.
      transcriptPath: isCloudChatAgent(target.agent) ? null : (read.transcriptPath ?? null)
    },
    'focused'
  )
  if (!prompt) {
    return null
  }
  const promptPath = await writeAgentSessionContextSnapshot(
    context.deps.journalDatabase.stateDirectory,
    `${sessionId}:agent-switch`,
    [cloudMoveNote(record.provider, target.agent), prompt].filter(Boolean).join('\n\n')
  )
  return {
    promptPath,
    excerpt: capturedText.slice(-MAX_AGENT_SESSION_AGENT_SWITCH_EXCERPT_CHARS),
    ...(read.transcriptPath ? { transcriptPath: read.transcriptPath } : {})
  }
}

export function agentSwitchMarker(
  from: AgentSessionRecord,
  change: Omit<AgentSessionAgentSwitch, 'sessionId' | 'fence'>,
  handoff: AgentSwitchHandoff | null,
  /** The client's name for the chosen account, where the host has none (Codex). */
  chosenLabel?: string
): AgentJournalPlainStatusItem {
  const toAccountLabel =
    accountLabel(change.provider, change.accountChoice) ??
    (change.accountChoice ? chosenLabel : undefined)
  // Guests read this row, and the cloud's login is often the one the chat leaves.
  const fromAccountLabel = isCloudChatAgent(change.provider)
    ? undefined
    : accountLabel(from.provider, from.accountChoice ?? null)
  const agentSwitch: AgentSessionAgentSwitchMark = {
    kind: change.kind,
    fromAgent: from.provider,
    toAgent: change.provider,
    ...(fromAccountLabel ? { fromAccountLabel } : {}),
    ...(toAccountLabel ? { toAccountLabel } : {}),
    ...(handoff
      ? {
          handoff: {
            excerpt: handoff.excerpt,
            ...(handoff.transcriptPath ? { transcriptPath: handoff.transcriptPath } : {})
          }
        }
      : {})
  }
  const account =
    toAccountLabel ?? (change.accountChoice ? 'another account' : "the host's account")
  return {
    kind: 'status',
    text:
      change.kind === 'agent'
        ? `Continued with ${formatAgentTypeLabel(change.provider)} · ${account}`
        : `Switched to ${account}`,
    presentation: AGENT_SESSION_AGENT_SWITCH_PRESENTATION,
    agentSwitch
  }
}

/** The Session History rows of the chain an agent switch retires. */
export function retiredProviderSessionIds(record: AgentSessionRecord): string[] {
  const history = structuredAgentRuntimeMetadata(record.provider)?.sessionHistory
  return record.providerHandleChain.map((link) =>
    history ? history.rowSessionId(link) : link.handle.nativeId
  )
}
