import type { CloudRunAccount } from '#shared/agent-launch/cloud/cloud-run-contract'
import { toSafeDisplayLine } from '#shared/text/display-text-safety'

const ORIGIN: Record<CloudRunAccount['source'], string> = {
  project: ", this project's default",
  active: ', the one active on this computer',
  chosen: ', the one picked for this chat'
}

/** `source` only while it is being picked: a chat's saved one may no longer be true. */
type Told = Pick<CloudRunAccount, 'label' | 'named'> & { source?: CloudRunAccount['source'] }

/** An account for a text a guest may read or a log may keep: a label that comes from its email, or
 *  one saved before Orca noted that, is not told. */
export function cloudAccountName({ label, named, source }: Told): string {
  const name = named && !label.includes('@') ? `"${toSafeDisplayLine(label)}"` : 'one with no name'
  return `${name}${source ? ORIGIN[source] : ''}`
}

/** Which account a cloud worker used and where the person changes it, for the agent that started it. */
export function cloudAccountWords(account: Told): string {
  return `Claude account used: ${cloudAccountName(account)}. The person can name accounts in Settings > AI Provider Accounts, and pick this project's in Settings > Projects > Agent defaults.`
}
