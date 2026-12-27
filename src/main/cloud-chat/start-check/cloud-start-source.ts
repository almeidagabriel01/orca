import type {
  AgentSessionCloudRun,
  CloudStartProblem
} from '#shared/agent-launch/cloud/cloud-run-contract'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { CloudStartAccount } from './cloud-start-account'
import type { CloudStartRequest } from './cloud-start-check'

export type CloudStartSource = Pick<AgentSessionCloudRun, 'source' | 'commit'>

/** Checks `origin`, the pushed commits and the owner's answer about a copy; it never pushes. */
export async function cloudStartSource(
  _runtime: OrcaRuntimeService,
  _request: CloudStartRequest,
  _account: CloudStartAccount
): Promise<{ ok: true; source: CloudStartSource } | { ok: false; problem: CloudStartProblem }> {
  throw new Error('Orca can’t check the code of a cloud run yet.')
}
