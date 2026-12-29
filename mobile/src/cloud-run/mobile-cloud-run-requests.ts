import type {
  CloudBringBackResult,
  CloudStartCheck
} from '../../../src/shared/agent-launch/cloud/cloud-run-contract'
import type { RpcSendParams } from '../../../src/shared/rpc-contract/rpc-send-params'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { RpcRefusedError } from '../transport/rpc/rpc-refused-error'

// Past a `git fetch` on a slow link, which both calls can run.
const CHECK_TIMEOUT_MS = 90_000
const CONSENT_TIMEOUT_MS = 15_000

type CloudReplies = {
  'agentSession.cloudStartCheck': CloudStartCheck
  'agentSession.setCloudCopyConsent': unknown
  'agentSession.bringBack': CloudBringBackResult
}

async function callCloudRun<Method extends keyof CloudReplies>(
  client: RpcClient,
  method: Method,
  params: RpcSendParams<Method>,
  timeoutMs: number
): Promise<CloudReplies[Method]> {
  const response = await client.sendRequest(method, params, { timeoutMs, budgetSpansConnect: true })
  if (!response.ok) {
    throw new RpcRefusedError(response.error.code, response.error.message, response.error.data)
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Preserve the established response shape at this boundary.
  return response.result as CloudReplies[Method]
}

export function checkMobileCloudStart(
  client: RpcClient,
  args: { repoId: string; baseBranch?: string }
): Promise<CloudStartCheck> {
  return callCloudRun(
    client,
    'agentSession.cloudStartCheck',
    {
      repo: `id:${args.repoId}`,
      ...(args.baseBranch ? { baseBranch: args.baseBranch } : {})
    },
    CHECK_TIMEOUT_MS
  )
}

export function setMobileCloudCopyConsent(
  client: RpcClient,
  args: { repoId: string; accountKey: string; value: 'allowed' | 'denied' }
): Promise<unknown> {
  return callCloudRun(
    client,
    'agentSession.setCloudCopyConsent',
    { repo: `id:${args.repoId}`, accountKey: args.accountKey, value: args.value },
    CONSENT_TIMEOUT_MS
  )
}

/** Shows the result; with `apply`, the one shown is applied. */
export function bringMobileCloudResult(
  client: RpcClient,
  sessionId: string,
  apply?: string
): Promise<CloudBringBackResult> {
  return callCloudRun(
    client,
    'agentSession.bringBack',
    { sessionId, ...(apply ? { apply } : {}) },
    CHECK_TIMEOUT_MS
  )
}
