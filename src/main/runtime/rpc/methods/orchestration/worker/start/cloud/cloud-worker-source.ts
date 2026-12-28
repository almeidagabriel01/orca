import type { CloudChatAgent } from '#shared/agent-launch/cloud/cloud-chat-agent'
import type { CloudStartProblem } from '#shared/agent-launch/cloud/cloud-run-contract'
import type { AgentLaunchModeReceipt } from '#shared/agent-launch/contracts/agent-launch-intent'
import { errorMessage } from '#shared/errors/error-message'
import { cloudAccountWords } from '../../../../../../../cloud-chat/start-check/cloud-account-words'
import {
  checkCloudStart,
  type CloudStartRequest
} from '../../../../../../../cloud-chat/start-check/cloud-start-check'
import { getStructuredAgentSessionHost } from '../../../../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrcaRuntimeService } from '../../../../../../orca-runtime'
import type { CloudWorker } from '../../../../../../orchestration/workers/cloud/cloud-worker'
import {
  sessionCallerOf,
  type OrchestrationEntryCaller
} from '../../../../../../orchestration/addressing/orchestration-caller-identity'
import { OrchestrationError } from '../../../../../../orchestration/orchestration-error'
import { refuseCloudWorker, requireCloudWorkerVendor } from './cloud-worker-start'

/** What the starting agent can do about it. */
function problemWords(problem: CloudStartProblem): string {
  switch (problem.code) {
    case 'cloud_account_not_connected':
      return "This project's Claude account isn't signed in on this computer. Only the person can sign in: tell them, or run the task here without --cloud."
    case 'cloud_account_changed':
      return "This project's Claude account now holds another login. Only the person can fix it: tell them, or run the task here without --cloud."
    case 'cloud_account_mismatch':
      return 'This project runs on another Claude account than --account names. Leave --account out.'
    case 'cloud_origin_mismatch':
      return `The base branch is on the remote ${JSON.stringify(problem.remote)}, and the cloud only gets code from \`origin\`. Start from a branch of \`origin\`, or run the task here without --cloud.`
    case 'cloud_commits_not_pushed': {
      const missing = [
        ...(problem.commits > 0
          ? [`${problem.commits} commit${problem.commits === 1 ? '' : 's'} not pushed`]
          : []),
        ...(problem.uncommittedChanges ? ['uncommitted changes'] : [])
      ].join(' and ')
      return `There are ${missing}, which the cloud won't see: it would start from ${problem.startCommit.slice(0, 12)}. If the task doesn't need them, add --accept-unpushed. If it does, run it here without --cloud. Don't push for the person.`
    }
    case 'cloud_copy_needs_owner':
      return "The cloud can't get this project from GitHub, so Orca would send a copy, and only the person can allow that, in Orca. Tell them, or run the task here without --cloud."
  }
}

const RETRY_KEEPS_ACCOUNT =
  'A retry stays on the account its first attempt ran on, and this start would use another. Tell the person, or start the task without --retry-of.'

async function checkedStart(
  runtime: OrcaRuntimeService,
  request: CloudStartRequest,
  retried: CloudWorker | null
): Promise<Omit<CloudWorker, 'agent' | 'startedBy' | 'why'>> {
  const checked = await checkCloudStart(runtime, request).catch((error: unknown) =>
    refuseCloudWorker(
      'cloud_worker_unsupported',
      `${errorMessage(error)} Run the task here without --cloud.`
    )
  )
  if (!checked.ok) {
    const { problem } = checked
    const words =
      retried && problem.code === 'cloud_account_mismatch'
        ? RETRY_KEEPS_ACCOUNT
        : problemWords(problem)
    const used =
      checked.account ??
      ('account' in problem
        ? { label: problem.account, ...('named' in problem ? { named: problem.named } : {}) }
        : undefined)
    const told = [words, used && cloudAccountWords(used), 'No effects were applied.']
    throw new OrchestrationError(problem.code, told.filter(Boolean).join(' '), {
      effectsApplied: false,
      problem: { ...problem, account: undefined, requested: undefined, accountKey: undefined }
    })
  }
  const { accountChoice, run } = checked.start
  const { accountKey, commit, source } = run
  // The same choice can hold another login by now, above all the computer's own account.
  if (retried && retried.accountKey !== accountKey) {
    return refuseCloudWorker('cloud_account_changed', RETRY_KEEPS_ACCOUNT)
  }
  return { commit, source, accountChoice, accountKey }
}

/** Throws before the brief is sent when another login took the account while the workspace and the
 *  chat were made. */
export function requireCloudWorkerLogin(
  { accountKey }: CloudWorker,
  sessionId: string | undefined
): void {
  const chat = sessionId ? getStructuredAgentSessionHost()?.deps.store.getRecord(sessionId) : null
  if (chat?.cloudRun && chat.cloudRun.accountKey !== accountKey) {
    throw new OrchestrationError(
      'cloud_account_changed',
      'Another login took the Claude account while this worker started, so it was sent nothing. Start it again.'
    )
  }
}

/** Everything a `--cloud` start needs before its Dispatch or its workspace exists; undefined for any
 *  other start. */
export async function prepareCloudWorker(
  runtime: OrcaRuntimeService,
  start: {
    agent: CloudChatAgent | null | undefined
    why: string | undefined
    mode: AgentLaunchModeReceipt
    /** The workspace it runs in, or where a new one is created. */
    worktree: { id: string; repoId: string } | undefined
    creationTarget: { repoSelector: string } | undefined
    baseBranch: string | undefined
    account: string | undefined
    acceptUnpushed: true | undefined
    /** What the Dispatch this start retries ran in the cloud. */
    retried: CloudWorker | null
    caller: OrchestrationEntryCaller | undefined
  }
): Promise<CloudWorker | undefined> {
  if (!start.agent || !start.why) {
    return undefined
  }
  const startedBy = sessionCallerOf(start.caller)?.orcaSessionId
  if (!startedBy) {
    return refuseCloudWorker(
      'cloud_worker_needs_chat',
      '--cloud works only from an agent in an Orca chat on this computer. Run the task here without --cloud.'
    )
  }
  const place = start.worktree
    ? { repo: `id:${start.worktree.repoId}`, worktree: `id:${start.worktree.id}` }
    : start.creationTarget && {
        repo: start.creationTarget.repoSelector,
        baseBranch: start.baseBranch
      }
  if (start.mode.mode !== 'structured' || !place) {
    return refuseCloudWorker(
      'cloud_worker_unsupported',
      `This workspace can't start a cloud worker: ${start.mode.detail} Run the task here without --cloud.`
    )
  }
  await requireCloudWorkerVendor(start.agent, start.caller)
  const { acceptUnpushed } = start
  // Another vendor's cloud has accounts of its own.
  const retried = start.retried?.agent === start.agent ? start.retried : null
  if (retried && !retried.accountChoice) {
    return refuseCloudWorker(
      'cloud_account_not_connected',
      "Orca doesn't know which account the first attempt ran on. Start the task without --retry-of."
    )
  }
  if (retried && start.account && start.account !== retried.accountChoice) {
    return refuseCloudWorker('cloud_account_mismatch', RETRY_KEEPS_ACCOUNT)
  }
  const account = retried?.accountChoice ?? start.account
  const from = await checkedStart(runtime, { ...place, account, acceptUnpushed }, retried)
  return { agent: start.agent, startedBy, why: start.why, ...from }
}
