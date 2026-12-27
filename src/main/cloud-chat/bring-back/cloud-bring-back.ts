import type { z } from 'zod'
import type { CloudBringBackResult } from '#shared/agent-launch/cloud/cloud-run-contract'
import type { BringBackParams } from '#shared/rpc-contract/structured-agent-session/cloud-run-params'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'

export async function bringCloudResultBack(
  _runtime: OrcaRuntimeService,
  _request: z.infer<typeof BringBackParams>
): Promise<CloudBringBackResult> {
  return { kind: 'refused', reason: 'unreadable' }
}
