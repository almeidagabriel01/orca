import { CLOUD_READ_AGAIN_MESSAGE } from '#shared/agent-launch/cloud/cloud-read-actions'
import { CLOUD_FOLLOW_MESSAGE } from '#shared/agent-launch/cloud/cloud-run-contract'

/** A restart's or "Try again"'s message. Orca may put context ahead of it, so it is matched at the end. */
export function asksToReadOnly(message: string): boolean {
  const end = message.trimEnd()
  return end.endsWith(CLOUD_FOLLOW_MESSAGE) || end.endsWith(CLOUD_READ_AGAIN_MESSAGE)
}
