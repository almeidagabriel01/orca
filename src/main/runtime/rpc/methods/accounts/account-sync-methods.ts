import {
  AccountSyncApplyParams,
  AccountSyncPullParams,
  type AccountSyncApplyResult
} from '../../../../../shared/agent-accounts/account-sync-manifest'
import {
  applyRemoteManifest,
  buildLocalManifest,
  type AccountSyncMetaStore
} from '../../../../agent-accounts/account-sync-reconcile'
import { accountSyncPorts } from '../../../../agent-accounts/account-sync-store-port'
import { defineMethod, type RpcContext } from '../../core'

function metaStore({ runtime }: RpcContext): AccountSyncMetaStore {
  const store = runtime.requireStore()
  return {
    get: () => store.getSettings().accountSyncMeta,
    set: (accountSyncMeta) => {
      if (!store.updateSettings) {
        throw new Error('This host cannot save account sync state.')
      }
      store.updateSettings({ accountSyncMeta })
    }
  }
}

// Metadata only (identity, name, order, active); credentials travel in a separate channel.
export const ACCOUNT_SYNC_METHODS = [
  defineMethod({
    name: 'accounts.syncApply',
    permission: 'accounts-admin',
    params: AccountSyncApplyParams,
    handler: async (params, ctx): Promise<AccountSyncApplyResult> => {
      const manifest = await applyRemoteManifest(
        accountSyncPorts(ctx.runtime.requireStore(), ctx.runtime.accountServices()),
        metaStore(ctx),
        params.manifest
      )
      ctx.runtime.notifyAccountNamesChanged()
      return { manifest }
    }
  }),
  defineMethod({
    name: 'accounts.syncPull',
    permission: 'accounts-admin',
    params: AccountSyncPullParams,
    handler: async (_params, ctx): Promise<AccountSyncApplyResult> => ({
      manifest: buildLocalManifest(
        accountSyncPorts(ctx.runtime.requireStore(), ctx.runtime.accountServices()),
        metaStore(ctx)
      )
    })
  })
]
