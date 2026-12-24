import { useEffect } from 'react'
import { useShallow } from '@/store/shallow'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import {
  mergeAccountSyncManifests,
  type AccountSyncApplyResult,
  type AccountSyncPullResult
} from '../../../../shared/agent-accounts/account-sync-manifest'
import {
  hasClaudeRefreshToken,
  stripClaudeRefreshToken,
  type AccountSecret,
  type AccountSecretsPayload
} from '../../../../shared/agent-accounts/account-sync-secrets'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { RpcMethodName } from '../../../../shared/rpc-contract/rpc-params-catalog.generated'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { callRuntimeRpc } from '../rpc/calls/runtime-rpc-call'
import { readOwnerAccounts, subscribeOwnerAccounts } from './observations/owner-accounts-stream'

export type Call = <T>(
  target: RuntimeClientTarget,
  method: RpcMethodName,
  params: unknown
) => Promise<T>

const LOCAL: RuntimeClientTarget = { kind: 'local' }
const OPTIONS = { background: true, timeoutMs: 30_000 }
// Keychain rotations raise no event; a slow poll (paused while hidden) catches a refreshed token.
const POLL_MS = 5 * 60_000

const defaultCall: Call = <T>(
  target: RuntimeClientTarget,
  method: RpcMethodName,
  params: unknown
): Promise<T> => callRuntimeRpc<T>(target, method, params, OPTIONS)

export type AccountSyncResult = 'synced' | 'unchanged' | 'unsupported' | 'failed'

/** Signature of what was last exchanged. Holds freshness numbers only, never token contents. */
const lastSignature = new Map<string, string>()

function buildFollowerSecrets(
  remote: AccountSecretsPayload | undefined,
  local: AccountSecretsPayload | undefined,
  ownerResult: AccountSyncApplyResult
): AccountSecretsPayload | undefined {
  const byKey = new Map<string, AccountSecret>()
  for (const s of remote?.secrets ?? []) {
    byKey.set(`${s.provider}:${s.accountId}`, s)
  }
  const acceptedOnOwner = new Set(
    (ownerResult.secretOutcomes ?? [])
      .filter((o) => o.status === 'written' || o.status === 'unchanged')
      .map((o) => `${o.provider}:${o.accountId}`)
  )
  // After the owner persists a local Claude login, send an access-only copy back so the follower sheds its refreshToken.
  for (const s of local?.secrets ?? []) {
    const key = `${s.provider}:${s.accountId}`
    if (s.provider === 'claude' && acceptedOnOwner.has(key) && hasClaudeRefreshToken(s.contents)) {
      const prev = byKey.get(key)
      if (!prev || s.updatedAt >= prev.updatedAt) {
        byKey.set(key, s)
      }
    }
  }
  if (byKey.size === 0) {
    return remote ? { version: 1, role: 'follower', secrets: [] } : undefined
  }
  const secrets = [...byKey.values()].map((s) =>
    s.provider === 'claude' ? { ...s, contents: stripClaudeRefreshToken(s.contents) } : s
  )
  return { version: 1, role: 'follower', secrets }
}

/**
 * Bidirectional sync with one host: newer account edits win, and the remote host is the
 * single refresh owner for Claude OAuth tokens. Followers receive access-only Claude tokens
 * so two machines never double-consume a single-use refresh token. Secrets stay in memory.
 */
export async function syncAccountsWithHost(
  environmentId: string,
  call: Call = defaultCall
): Promise<AccountSyncResult> {
  const target: RuntimeClientTarget = { kind: 'environment', environmentId }
  try {
    const [local, remote] = await Promise.all([
      call<AccountSyncPullResult>(LOCAL, 'accounts.syncPull', {
        includeSecrets: true
      }),
      call<AccountSyncPullResult>(target, 'accounts.syncPull', {
        includeSecrets: true,
        refreshExpiring: true
      })
    ])
    const manifest = mergeAccountSyncManifests(local.manifest, remote.manifest)
    const signature = JSON.stringify([
      manifest,
      local.secrets?.secrets.map(
        (s) =>
          `${s.provider}:${s.accountId}:${s.updatedAt}:${s.provider === 'claude' ? Number(hasClaudeRefreshToken(s.contents)) : 0}`
      ),
      remote.secrets?.secrets.map((s) => `${s.provider}:${s.accountId}:${s.updatedAt}`)
    ])
    if (lastSignature.get(environmentId) === signature) {
      return 'unchanged'
    }
    const ownerResult = await call<AccountSyncApplyResult>(target, 'accounts.syncApply', {
      manifest,
      ...(local.secrets ? { secrets: { ...local.secrets, role: 'owner' as const } } : {})
    })
    const followerSecrets = buildFollowerSecrets(remote.secrets, local.secrets, ownerResult)
    await call<AccountSyncApplyResult>(LOCAL, 'accounts.syncApply', {
      manifest,
      ...(followerSecrets ? { secrets: followerSecrets } : {})
    })
    // Recorded after both writes: a failure above retries the whole exchange.
    lastSignature.set(environmentId, signature)
    return 'synced'
  } catch (error) {
    // Older hosts answer method_not_found; the message never carries credentials.
    const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null
    return code === 'method_not_found' ? 'unsupported' : 'failed'
  }
}

const running = new Set<string>()
const rerun = new Set<string>()

function requestSync(environmentId: string): void {
  if (running.has(environmentId)) {
    rerun.add(environmentId)
    return
  }
  running.add(environmentId)
  void syncAccountsWithHost(environmentId).finally(() => {
    running.delete(environmentId)
    if (rerun.delete(environmentId)) {
      requestSync(environmentId)
    }
  })
}

/** "Sync now" button: bypasses the unchanged check and reports per host. */
export async function syncAccountsNow(environmentIds: string[]): Promise<AccountSyncResult[]> {
  return Promise.all(
    environmentIds.map((id) => {
      lastSignature.delete(id)
      return syncAccountsWithHost(id)
    })
  )
}

/** Syncs accounts and credentials with each saved host on connect, on account changes and periodically. */
export function useAccountSync(): void {
  const idsKey = useAppStoreKey(
    'runtimeEnvironments',
    useShallow((environments) => environments.map((environment) => environment.id))
  ).join('|')
  const claude = useAppStoreKey('settings', (settings) => settings?.claudeManagedAccounts)
  const codex = useAppStoreKey('settings', (settings) => settings?.codexManagedAccounts)
  const names = useAppStoreKey('settings', (settings) => settings?.accountNames)

  useEffect(() => {
    const ids = idsKey ? idsKey.split('|') : []
    const unsubscribes = ids.map((id) =>
      subscribeOwnerAccounts(id, () => {
        if (readOwnerAccounts(id)?.failure !== 'unreachable') {
          requestSync(id)
        }
      })
    )
    const stopPolling = installWindowVisibilityInterval({
      run: () => ids.forEach(requestSync),
      intervalMs: POLL_MS
    })
    return () => {
      unsubscribes.forEach((unsubscribe) => unsubscribe())
      stopPolling()
    }
  }, [idsKey])

  useEffect(() => {
    for (const id of idsKey ? idsKey.split('|') : []) {
      requestSync(id)
    }
  }, [idsKey, claude, codex, names])
}
