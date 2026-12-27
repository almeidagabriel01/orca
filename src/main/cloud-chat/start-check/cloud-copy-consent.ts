import type { z } from 'zod'
import type { SetCloudCopyConsentParams } from '#shared/rpc-contract/structured-agent-session/cloud-run-params'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'

/** Saves the owner's answer in the project's `cloudCopyConsent`. */
export async function saveCloudCopyConsent(
  runtime: Pick<OrcaRuntimeService, 'showRepo' | 'updateRepo'>,
  { repo: selector, accountKey, value }: z.infer<typeof SetCloudCopyConsentParams>
): Promise<void> {
  const repo = await runtime.showRepo(selector)
  await runtime.updateRepo(selector, {
    cloudCopyConsent: { ...repo.cloudCopyConsent, [accountKey]: value }
  })
}
