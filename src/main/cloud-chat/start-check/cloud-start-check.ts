import type { z } from 'zod'
import type {
  AgentSessionCloudRun,
  CloudRunAccount,
  CloudStartProblem
} from '#shared/agent-launch/cloud/cloud-run-contract'
import type { CloudStartCheckParams } from '#shared/rpc-contract/structured-agent-session/cloud-run-params'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { cloudStartAccount } from './cloud-start-account'
import { cloudStartSource } from './cloud-start-source'

export type CloudStartRequest = z.infer<typeof CloudStartCheckParams>

/** What a new cloud chat saves with its record. */
export type CloudStart = { accountChoice: string; run: AgentSessionCloudRun }

/** Runs before a workspace or a session is created, and again right before each session starts. */
export async function checkCloudStart(
  runtime: OrcaRuntimeService,
  request: CloudStartRequest
): Promise<
  | { ok: true; start: CloudStart }
  | { ok: false; problem: CloudStartProblem; account?: CloudRunAccount }
> {
  const found = await cloudStartAccount(runtime, request)
  if (!found.ok) {
    return found
  }
  const from = await cloudStartSource(runtime, request, found.account)
  if (!from.ok) {
    return { ...from, account: found.account.account }
  }
  const { accountChoice, account, accountKey } = found.account
  return { ok: true, start: { accountChoice, run: { account, accountKey, ...from.source } } }
}
