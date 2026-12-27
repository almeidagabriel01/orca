import type { CloudChatAgent } from '#shared/agent-launch/cloud/cloud-chat-agent'
import type { CloudStartProblem } from '#shared/agent-launch/cloud/cloud-run-contract'
import type { AgentLaunchModeReceipt } from '#shared/agent-launch/contracts/agent-launch-intent'
import { errorMessage } from '#shared/errors/error-message'
import {
  checkCloudStart,
  type CloudStartRequest
} from '../../../../../../../cloud-chat/start-check/cloud-start-check'
import type { OrcaRuntimeService } from '../../../../../../orca-runtime'
import type { CloudWorker } from '../../../../../../orchestration/workers/cloud/cloud-worker'
import {
  sessionCallerOf,
  type OrchestrationEntryCaller
} from '../../../../../../orchestration/addressing/orchestration-caller-identity'
import { OrchestrationError } from '../../../../../../orchestration/orchestration-error'
import { refuseCloudWorker, requireCloudWorkerVendor } from './cloud-worker-start'

/** What the starting agent can do about it. The account's label may be an email, so it is never told: the
 *  agent's output may be logged. */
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

async function checkedStart(
  runtime: OrcaRuntimeService,
  request: CloudStartRequest
): Promise<Pick<CloudWorker, 'commit' | 'source'>> {
  const checked = await checkCloudStart(runtime, request).catch((error: unknown) =>
    refuseCloudWorker(
      'cloud_worker_unsupported',
      `${errorMessage(error)} Run the task here without --cloud.`
    )
  )
  if (!checked.ok) {
    const { problem } = checked
    throw new OrchestrationError(
      problem.code,
      `${problemWords(problem)} No effects were applied.`,
      {
        effectsApplied: false,
        problem: { ...problem, account: undefined, requested: undefined, accountKey: undefined }
      }
    )
  }
  const { commit, source } = checked.start.run
  return { commit, source }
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
  const { account, acceptUnpushed } = start
  const from = await checkedStart(runtime, { ...place, account, acceptUnpushed })
  return { agent: start.agent, startedBy, why: start.why, ...from }
}
