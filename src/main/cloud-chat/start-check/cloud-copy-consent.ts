import type { z } from 'zod'
import type { SetCloudCopyConsentParams } from '#shared/rpc-contract/structured-agent-session/cloud-run-params'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'

/** Saves the owner's answer in the project's `cloudCopyConsent`. */
export async function saveCloudCopyConsent(
  _runtime: OrcaRuntimeService,
  _answer: z.infer<typeof SetCloudCopyConsentParams>
): Promise<void> {
  throw new Error('Orca can’t save this answer yet.')
}
