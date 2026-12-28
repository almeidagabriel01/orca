import type { CloudRunAccount } from '#shared/agent-launch/cloud/cloud-run-contract'
import { toSafeDisplayLine } from '#shared/text/display-text-safety'

const ORIGIN: Record<CloudRunAccount['source'], string> = {
  project: ", this project's default",
  active: ', the one active on this computer',
  chosen: ', the one picked for this task'
}

/** Which account a cloud start used and where the person changes it, for the agent that started it.
 *  A label that is an email is not told: the agent's output may be logged. */
export function cloudAccountWords({
  label,
  source
}: Pick<CloudRunAccount, 'label'> & Partial<CloudRunAccount>): string {
  const name = label.includes('@')
    ? 'one without a name of its own'
    : `"${toSafeDisplayLine(label)}"`
  return `Claude account used: ${name}${source ? ORIGIN[source] : ''}. The person can pick this project's account in Settings > Projects > Agent defaults.`
}
