import {
  MergeAccountNamesParams,
  RenameAccountParams,
  RenameDataAccountParams,
  SetAccountNameParams
} from '#shared/rpc-contract/accounts/accounts-params'
import {
  mergeStoredAccountNames,
  setStoredAccountName,
  type AccountNamesStore
} from '../../../../account-names/stored-account-names'
import { defineMethod, type RpcContext } from '../../core'
import type { RpcResultByMethod } from '#shared/rpc-contract/rpc-result-by-method'

function namesStore({ runtime }: RpcContext): AccountNamesStore {
  const store = runtime.requireStore()
  if (!store.updateSettings) {
    throw new Error('This host cannot save account names.')
  }
  return {
    getSettings: () => store.getSettings(),
    updateSettings: (patch, options) => store.updateSettings?.(patch, options)
  }
}

// Separate methods so hosts older than account names answer method_not_found, not a wrong write.
export const ACCOUNT_RENAME_METHODS = [
  defineMethod({
    name: 'accounts.renameData',
    permission: 'accounts-admin',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: RenameDataAccountParams,
    handler: async (params, { runtime }): Promise<RpcResultByMethod['accounts.renameData']> =>
      runtime.renameDataAccount(params.provider, params.accountId, params.label)
  }),
  defineMethod({
    name: 'accounts.renameClaude',
    permission: 'accounts-admin',
    share: 'not-shared',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    params: RenameAccountParams,
    handler: async (params, { runtime }): Promise<RpcResultByMethod['accounts.renameClaude']> =>
      runtime.renameManagedAccount('claude', params.accountId, params.displayName)
  }),
  defineMethod({
    name: 'accounts.renameCodex',
    permission: 'accounts-admin',
    share: 'not-shared',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    params: RenameAccountParams,
    handler: async (params, { runtime }): Promise<RpcResultByMethod['accounts.renameCodex']> =>
      runtime.renameManagedAccount('codex', params.accountId, params.displayName)
  }),
  // Any provider whose login has an email (Antigravity and others without saved-account names).
  defineMethod({
    name: 'accounts.setName',
    permission: 'accounts-admin',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: SetAccountNameParams,
    handler: async (params, ctx): Promise<RpcResultByMethod['accounts.setName']> => {
      const store = namesStore(ctx)
      const identity = { email: params.email, organization: params.organization }
      if (setStoredAccountName(store, params.provider, identity, params.name)) {
        ctx.runtime.notifyAccountNamesChanged()
      }
      return { accountNames: store.getSettings().accountNames ?? {} }
    }
  }),
  // Names are global: clients carry each host's names to the others, newest entry winning.
  defineMethod({
    name: 'accounts.getNames',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: null,
    handler: async (_, { runtime }): Promise<RpcResultByMethod['accounts.getNames']> => ({
      accountNames: runtime.requireStore().getSettings().accountNames ?? {}
    })
  }),
  defineMethod({
    name: 'accounts.mergeNames',
    permission: 'accounts-admin',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: MergeAccountNamesParams,
    handler: async (params, ctx): Promise<RpcResultByMethod['accounts.mergeNames']> => {
      const store = namesStore(ctx)
      if (mergeStoredAccountNames(store, params.names)) {
        ctx.runtime.notifyAccountNamesChanged()
      }
      return { accountNames: store.getSettings().accountNames ?? {} }
    }
  })
]
