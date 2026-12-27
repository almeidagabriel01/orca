import { toast } from 'sonner'
import { errorMessage } from '../../../../../shared/errors/error-message'
import type { CloudStartCheck } from '../../../../../shared/agent-launch/cloud/cloud-run-contract'
import type { CloudStartCheckState, CloudStartSubject } from './use-cloud-start-check'
import type { useCloudCopyQuestion } from './use-cloud-copy-question'

/** Whether the start may go on, asked at the moment the person presses the button. */
export async function confirmCloudStart(
  subject: CloudStartSubject,
  check: CloudStartCheckState,
  question: ReturnType<typeof useCloudCopyQuestion>
): Promise<boolean> {
  // Only what the person has already been told stays behind is accepted.
  const told = unpushed(check.result)
  try {
    let result = await check.check()
    if (result?.ok === false && result.problem.code === 'cloud_copy_needs_owner') {
      if (!(await question.ask(subject, result.problem))) {
        return false
      }
      result = await check.check()
    }
    if (told && unpushed(result) === told) {
      result = await check.check(true)
    }
    return result?.ok === true
  } catch (error) {
    toast.error(errorMessage(error))
    return false
  }
}

/** What an answer says stays behind, to tell whether it is still what was shown; null for others. */
function unpushed(result: CloudStartCheck | null): string | null {
  return result?.ok === false && result.problem.code === 'cloud_commits_not_pushed'
    ? JSON.stringify(result.problem)
    : null
}
