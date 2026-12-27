import type { CloudStartProblem } from '../../../../../shared/agent-launch/cloud/cloud-run-contract'
import type { CloudStartCheckState } from './use-cloud-start-check'

/** Problems that stop the start; the others let the person go on. */
export function cloudStartBlocks(problem: CloudStartProblem): boolean {
  return problem.code !== 'cloud_commits_not_pushed' && problem.code !== 'cloud_copy_needs_owner'
}

/** The account's name for the agent field, which a refusal may only carry in its problem. */
export function cloudCheckAccountName(check: CloudStartCheckState): string | undefined {
  const { result } = check
  if (result?.ok === false && 'account' in result.problem) {
    return result.problem.account
  }
  return result?.account?.label
}
