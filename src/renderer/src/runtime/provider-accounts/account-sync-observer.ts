import { useEffect } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store/index'
import {
  mergeAccountSyncManifests,
  type AccountSyncApplyResult,
  type AccountSyncPullResult
} from '../../../../shared/agent-accounts/account-sync-manifest'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { callRuntimeRpc } from '../rpc/calls/runtime-rpc-call'
import { readOwnerAccounts, subscribeOwnerAccounts } from './observations/owner-accounts-stream'

export type Call = <T>(target: RuntimeClientTarget, method: string, params: unknown) => Promise<T>

const LOCAL: RuntimeClientTarget = { kind: 'local' }
const OPTIONS = { background: true, timeoutMs: 30_000 }
// Keychain rotations raise no event; a slow poll (paused while hidden) catches a refreshed token.
const POLL_MS = 5 * 60_000

const defaultCall: Call = (target, method, params) =>
  callRuntimeRpc(target, method, params, OPTIONS)

export type AccountSyncResult = 'synced' | 'unchanged' | 'unsupported' | 'failed'

/** Signature of what was last exchanged. Holds freshness numbers only, never token contents. */
const lastSignature = new Map<string, string>()

/**
 * Bidirectional sync with one host: newer account edits win, and newer credentials win
 * (Mac Claude is send-only: the host cannot write the Keychain). Secrets stay in memory.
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
        includeSecrets: true
      })
    ])
    const manifest = mergeAccountSyncManifests(local.manifest, remote.manifest)
    const signature = JSON.stringify([
      manifest,
      local.secrets?.secrets.map((s) => `${s.provider}:${s.accountId}:${s.updatedAt}`),
      remote.secrets?.secrets.map((s) => `${s.provider}:${s.accountId}:${s.updatedAt}`)
    ])
    if (lastSignature.get(environmentId) === signature) {
      return 'unchanged'
    }
    await call<AccountSyncApplyResult>(target, 'accounts.syncApply', {
      manifest,
      ...(local.secrets ? { secrets: local.secrets } : {})
    })
    await call<AccountSyncApplyResult>(LOCAL, 'accounts.syncApply', {
      manifest,
      ...(remote.secrets ? { secrets: remote.secrets } : {})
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
  const idsKey = useAppStore(
    useShallow((s) => s.runtimeEnvironments.map((environment) => environment.id))
  ).join('|')
  const claude = useAppStore((s) => s.settings?.claudeManagedAccounts)
  const codex = useAppStore((s) => s.settings?.codexManagedAccounts)
  const names = useAppStore((s) => s.settings?.accountNames)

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
