import type {
  AgentSessionCloudRun,
  CloudStartProblem
} from '#shared/agent-launch/cloud/cloud-run-contract'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { CloudStartRequest } from './cloud-start-check'

export type CloudStartAccount = Pick<AgentSessionCloudRun, 'account' | 'accountKey'> & {
  /** Saved as the chat's `accountChoice`: always a concrete one. */
  accountChoice: string
  /** Its folder, as saved in the chat's `accountHome`. The computer's default is `~/.claude`, whose
   *  state file is `~/.claude.json`. */
  accountHome: string
}

/** The project's account, else the one active now; it never falls back to another. */
export async function cloudStartAccount(
  _runtime: OrcaRuntimeService,
  _request: CloudStartRequest
): Promise<{ ok: true; account: CloudStartAccount } | { ok: false; problem: CloudStartProblem }> {
  throw new Error('Orca can’t check the account of a cloud run yet.')
}
