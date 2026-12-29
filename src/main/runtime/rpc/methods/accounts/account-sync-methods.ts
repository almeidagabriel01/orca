import type { OrcadFeature } from '../../startup/orcad-readiness'
import {
  AccountSyncApplyParams,
  AccountSyncPullParams,
  EMPTY_ACCOUNT_SYNC_MANIFEST,
  mergeAccountSyncManifests,
  type AccountSyncApplyResult,
  type AccountSyncManifest,
  type AccountSyncPullResult
} from '#shared/account-sync/account-sync-manifest'
import { buildSyncedUiBlock, syncedUiUpdatesFromBlock } from '#shared/account-sync/account-sync-ui'
import {
  applyRemoteManifest,
  buildLocalManifest,
  type AccountSyncMetaStore
} from '../../../../agent-accounts/account-sync-reconcile'
import {
  accountSyncPorts,
  clearAwaitingCredential
} from '../../../../agent-accounts/account-sync-store-port'
import { createHostAccountSecretSync } from '../../../../agent-accounts/host-account-secret-sync'
import { defineMethod, type RpcContext } from '../../core'

function metaStore({ runtime }: RpcContext): AccountSyncMetaStore {
  const store = runtime.parts.host.requireStore()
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

function ports(ctx: RpcContext) {
  const store = ctx.runtime.parts.host.requireStore()
  return accountSyncPorts(
    {
      getSettings: () => store.getSettings(),
      updateSettings: (patch, options) => store.updateSettings?.(patch, options)
    },
    ctx.runtime.parts.host.accounts.requireServices()
  )
}

function secretSync({ runtime }: RpcContext) {
  return createHostAccountSecretSync(() => runtime.parts.host.requireStore().getSettings())
}

/** One toggle set for both machines: the newer block wins (last writer). */
function mergeUiBlocks(
  local: AccountSyncManifest['ui'],
  remote: AccountSyncManifest['ui']
): AccountSyncManifest['ui'] {
  return mergeAccountSyncManifests(
    { ...EMPTY_ACCOUNT_SYNC_MANIFEST, ui: local },
    { ...EMPTY_ACCOUNT_SYNC_MANIFEST, ui: remote }
  ).ui
}

// Metadata and toggles in the manifest; credentials only in the optional secrets channel.
const ACCOUNT_SYNC_METHOD_DEFINITIONS = [
  defineMethod({
    name: 'accounts.syncApply',
    permission: 'accounts-admin',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: AccountSyncApplyParams,
    handler: async (params, ctx): Promise<AccountSyncApplyResult> => {
      const { runtime } = ctx
      const ui = mergeUiBlocks(
        buildSyncedUiBlock(runtime.parts.commands.getUIState()),
        params.manifest.ui
      )
      const uiUpdates = syncedUiUpdatesFromBlock(ui, runtime.parts.commands.getUIState())
      if (uiUpdates) {
        runtime.parts.commands.updateUIState(uiUpdates)
      }
      let manifest = await applyRemoteManifest(ports(ctx), metaStore(ctx), params.manifest)
      let secretOutcomes: AccountSyncApplyResult['secretOutcomes']
      if (params.secrets) {
        // Accounts exist now; write their credentials, then retry the selection that waited on them.
        secretOutcomes = await secretSync(ctx).apply(params.secrets)
        if (secretOutcomes.some((o) => o.status === 'written')) {
          clearAwaitingCredential(
            {
              getSettings: () => runtime.parts.host.requireStore().getSettings(),
              updateSettings: (patch, options) =>
                runtime.parts.host.requireStore().updateSettings?.(patch, options)
            },
            secretOutcomes
          )
          manifest = await applyRemoteManifest(ports(ctx), metaStore(ctx), params.manifest)
        }
      }
      runtime.parts.host.accounts.notifyNamesChanged()
      return { manifest: { ...manifest, ui }, ...(secretOutcomes ? { secretOutcomes } : {}) }
    }
  }),
  defineMethod({
    name: 'accounts.syncPull',
    permission: 'accounts-admin',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: AccountSyncPullParams,
    handler: async (params, ctx): Promise<AccountSyncPullResult> => {
      const manifest = {
        ...buildLocalManifest(ports(ctx), metaStore(ctx)),
        ui: buildSyncedUiBlock(ctx.runtime.parts.commands.getUIState())
      }
      return params.includeSecrets
        ? {
            manifest,
            secrets: await secretSync(ctx).collect({
              refreshExpiring: Boolean(params.refreshExpiring)
            })
          }
        : { manifest }
    }
  })
]

export const ACCOUNT_SYNC_METHODS = ACCOUNT_SYNC_METHOD_DEFINITIONS.map((method) => ({
  ...method,
  requires: ['accounts'] satisfies OrcadFeature[]
}))
