import type { CloudStartProblem } from '#shared/agent-launch/cloud/cloud-run-contract'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { checkCloudStart, type CloudStart } from './cloud-start-check'

/** Never names the account: its label may be an email, and these words reach logs. */
const WORDS: Record<CloudStartProblem['code'], string> = {
  cloud_account_not_connected:
    'The Claude account of this cloud chat isn’t connected on this computer. Orca won’t use another account.',
  cloud_account_changed:
    'The Claude account of this cloud chat holds another login now. Orca won’t use another account.',
  cloud_account_mismatch: 'This project runs on another Claude account.',
  cloud_origin_mismatch: 'The base branch isn’t on `origin`, the only remote the cloud uses.',
  cloud_commits_not_pushed: 'Some commits aren’t on `origin`, so the cloud can’t see them.',
  cloud_copy_needs_owner:
    'The cloud would get a copy of this project, and nobody allowed that for this account.'
}

export const cloudStartWords = (code: CloudStartProblem['code']): string => WORDS[code]

export class CloudStartError extends Error {
  readonly code: CloudStartProblem['code']
  readonly data: { problem: CloudStartProblem }

  constructor(problem: CloudStartProblem) {
    super(cloudStartWords(problem.code))
    this.name = 'CloudStartError'
    this.code = problem.code
    this.data = { problem }
  }
}

/** The check a chat passes right before it is saved as a cloud chat. The unpushed commits were
 *  already told to whoever starts it. */
export async function requireCloudStart(
  runtime: OrcaRuntimeService,
  worktree: string,
  account: string | undefined
): Promise<CloudStart> {
  const repo = await runtime.structuredSessionLocations.repoOf(worktree)
  if (!repo) {
    throw new Error('A cloud chat needs a project with a Git repository.')
  }
  const checked = await checkCloudStart(runtime, {
    repo: `id:${repo.id}`,
    worktree,
    account,
    acceptUnpushed: true
  })
  if (!checked.ok) {
    throw new CloudStartError(checked.problem)
  }
  return checked.start
}
