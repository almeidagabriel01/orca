import { toast } from 'sonner'
import { errorMessage } from '../../../../../shared/errors/error-message'
import type { CloudStartCheckState, CloudStartSubject } from './use-cloud-start-check'
import type { useCloudCopyQuestion } from './use-cloud-copy-question'

/** Whether the start may go on, asked at the moment the person presses the button. */
export async function confirmCloudStart(
  subject: CloudStartSubject,
  check: CloudStartCheckState,
  question: ReturnType<typeof useCloudCopyQuestion>
): Promise<boolean> {
  // Only what the person has already been told stays behind is accepted.
  const told =
    check.result?.ok === false && check.result.problem.code === 'cloud_commits_not_pushed'
  try {
    let result = await check.check(told)
    if (result?.ok === false && result.problem.code === 'cloud_copy_needs_owner') {
      if (!(await question.ask(subject, result.problem))) {
        return false
      }
      result = await check.check()
    }
    return result?.ok === true
  } catch (error) {
    toast.error(errorMessage(error))
    return false
  }
}
