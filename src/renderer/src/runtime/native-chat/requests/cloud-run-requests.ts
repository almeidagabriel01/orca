import { callRuntimeRpc } from '../../rpc/calls/runtime-rpc-call'
import type { CloudStartCheck } from '../../../../../shared/agent-launch/cloud/cloud-run-contract'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

/** The check fetches `origin` before it answers. */
const CHECK_TIMEOUT_MS = 90_000
/** Names of the accounts this person allowed here; the host keeps only their keys. */
const ACCOUNT_NAMES_KEY = 'orca.cloudCopyAccountNames'

export type CloudStartQuery = {
  repo: string
  worktree?: string
  baseBranch?: string
  acceptUnpushed?: true
}

export function requestCloudStartCheck(
  target: RuntimeClientTarget,
  query: CloudStartQuery
): Promise<CloudStartCheck> {
  return callRuntimeRpc<CloudStartCheck>(target, 'agentSession.cloudStartCheck', query, {
    timeoutMs: CHECK_TIMEOUT_MS
  })
}

export async function requestCloudCopyConsent(
  target: RuntimeClientTarget,
  answer: { repo: string; accountKey: string; value: 'allowed' | 'denied' }
): Promise<void> {
  await callRuntimeRpc(target, 'agentSession.setCloudCopyConsent', answer)
}

function readAccountNames(): Record<string, string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(ACCOUNT_NAMES_KEY) ?? '{}')
    return Object.fromEntries(
      Object.entries(saved ?? {}).filter(([, name]) => typeof name === 'string')
    )
  } catch {
    return {}
  }
}

export function cloudAccountName(accountKey: string): string | undefined {
  return readAccountNames()[accountKey]
}

export function rememberCloudAccountName(accountKey: string, name: string): void {
  try {
    localStorage.setItem(
      ACCOUNT_NAMES_KEY,
      JSON.stringify({ ...readAccountNames(), [accountKey]: name })
    )
  } catch {
    // Only the settings row's wording depends on it.
  }
}
