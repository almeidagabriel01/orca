import {
  CLOUD_START_NEEDS_OWNER,
  type CloudStartProblem
} from '#shared/agent-launch/cloud/cloud-run-contract'
import {
  agentSessionFailureFact,
  providerDiagnostic
} from '#shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureWords } from '#shared/agent-session/failures/agent-session-failure-words'
import { isLegacyAgentSessionAccountHome } from '#shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { typedByGuest } from '#shared/agent-session/journal/agent-journal-typed-by'
import { errorMessage } from '#shared/errors/error-message'
import { CLOUD_NEW_SESSION_PREFIX } from '#shared/agent-launch/cloud/cloud-read-actions'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { StructuredAgentSessionAdapter } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { cloudChatThreadsDirectory } from '../bridge/cloud-chat-thread'
import {
  cloudCopyNeededPath,
  cloudStartSourcePath,
  saveCloudStartSource
} from '../bridge/cloud-chat-start-source'
import { claudeCloudConfigDir } from '../launch/claude-cloud-config-dir'
import { readCloudChatThread } from '../launch/cloud-chat-thread-lookup'
import { cloudAccountName } from './cloud-account-words'
import { cloudRunAccountProblem } from './cloud-run-account-problem'
import { cloudStartSource } from './cloud-start-source'

const OTHER_ACCOUNT =
  'To use another account, pick it in Settings > Projects > Agent defaults and start a new chat'

// ponytail: a sent message's rejection is plain English, like the bridge's own errors.
function sentence(problem: CloudStartProblem, account: string): string {
  if (problem.code === 'cloud_copy_needs_owner') {
    return `Orca needs your OK before it sends a copy of this project to Anthropic from this account (${account}). Answer in this chat on the computer, then send again. ${OTHER_ACCOUNT}`
  }
  if (problem.code === 'cloud_origin_mismatch') {
    return `The base branch is on the remote \`${problem.remote}\`, and the cloud only uses \`origin\``
  }
  return `Orca can’t start this cloud session (${problem.code})`
}

type Message = Parameters<StructuredAgentSessionAdapter['dispatch']>[0]
export type CloudSessionStartRefusal = (
  sessionId: string,
  message: Pick<Message, 'body'>
) => Promise<string | null>

/** At the start of a block: Orca may put its own context, in blocks, ahead of the person's words. */
function asksForNewSession({ body }: Pick<Message, 'body'>): boolean {
  return body.blocks.some(
    (block) => block.type === 'text' && block.text.startsWith(CLOUD_NEW_SESSION_PREFIX)
  )
}

const textOf = ({ body }: Pick<Message, 'body'>): string =>
  body.blocks.map((block) => (block.type === 'text' ? block.text : '')).join('\n\n')

/** Why `message` may not start a cloud session now; null when it may, or starts none. */
export async function cloudSessionStartRefusal(
  runtime: Pick<OrcaRuntimeService, 'showRepo' | 'showManagedWorktree'>,
  sessionId: string,
  message: Pick<Message, 'body'>
): Promise<string | null> {
  const host = getStructuredAgentSessionHost()
  const record = host?.deps.store.getRecord(sessionId)
  if (!host || record?.provider !== 'claude-cloud') {
    return null
  }
  // The bridge reads the request anywhere in the text.
  if (typedByGuest(message.body) && textOf(message).includes(CLOUD_NEW_SESSION_PREFIX)) {
    return CLOUD_START_NEEDS_OWNER
  }
  const fresh = asksForNewSession(message)
  if (!fresh && (await readCloudChatThread(host, sessionId)).url) {
    return null
  }
  if (typedByGuest(message.body)) {
    return CLOUD_START_NEEDS_OWNER
  }
  const { cloudRun: run, accountChoice, accountHome, location } = record
  if (!run || !isLegacyAgentSessionAccountHome(accountHome)) {
    return 'Orca doesn’t know which account this cloud chat belongs to. Start a new chat in the cloud'
  }
  const account = cloudAccountName({ ...run.account, source: undefined })
  try {
    // The answer about a copy is for one login, and the CLI runs on whoever is in the folder now.
    const login = await cloudRunAccountProblem(
      claudeCloudConfigDir(accountHome.path),
      run.accountKey
    )
    if (login) {
      return login === 'cloud_account_changed'
        ? `Another account is signed in where this chat’s account was. Sign in to the account it started on (${account})`
        : `The account this chat started on (${account}) isn’t connected. ${OTHER_ACCOUNT}`
    }
    const worktree = await runtime.showManagedWorktree(`id:${location.workspaceId}`)
    // The person saw the unpushed commits when they started the chat.
    const repo = await runtime.showRepo(`id:${worktree.repoId}`)
    const checked = await cloudStartSource(
      runtime,
      { repo: `id:${repo.id}`, worktree: `id:${worktree.id}`, acceptUnpushed: true },
      {
        accountChoice: accountChoice ?? '',
        account: run.account,
        accountKey: run.accountKey,
        accountHome: accountHome.path
      }
    )
    if (!checked.ok) {
      return sentence(checked.problem, account)
    }
    // The bridge starts from this check, not from the one its chat was created with.
    const threads = cloudChatThreadsDirectory(host.deps.journalDatabase.stateDirectory)
    await saveCloudStartSource(cloudStartSourcePath(threads, sessionId), {
      ...checked.source,
      ...(checked.copy ? { copy: checked.copy } : {}),
      ...(fresh ? { fresh } : {}),
      briefCommit: run.commit,
      copyNeededPath: cloudCopyNeededPath(threads, run.accountKey, repo.path),
      accountName: account
    })
    return null
  } catch (error) {
    return errorMessage(error)
  }
}

/** Checks on the host before every message that would start a cloud session: from the screen, a
 *  chat made earlier, a bot's mail, a resume or a new session asked for in the chat. */
export function withCloudStartGate<Adapter extends Pick<StructuredAgentSessionAdapter, 'dispatch'>>(
  adapter: Adapter,
  refusal: CloudSessionStartRefusal
): Adapter {
  const dispatch = adapter.dispatch.bind(adapter)
  adapter.dispatch = async (input) => {
    const why = await refusal(input.sessionId, input)
    return why === null
      ? dispatch(input)
      : {
          state: 'rejected',
          ...agentSessionFailureWords(
            agentSessionFailureFact('providerRejected', {
              detail: providerDiagnostic(why, 'person'),
              neverReachedAgent: true
            }),
            { surface: 'rejection', agentName: 'Claude' }
          )
        }
  }
  return adapter
}
