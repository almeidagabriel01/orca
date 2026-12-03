import {
  AccountSyncApplyParams,
  AccountSyncPullParams
} from '../../../../../shared/agent-accounts/account-sync-manifest'
import { defineMethod } from '../../core'

// Skeleton: contract only; the reconciliation lands in the next phase.
export const ACCOUNT_SYNC_METHODS = [
  defineMethod({
    name: 'accounts.syncApply',
    permission: 'accounts-admin',
    params: AccountSyncApplyParams,
    handler: async () => {
      throw new Error('not-implemented: accounts.syncApply')
    }
  }),
  defineMethod({
    name: 'accounts.syncPull',
    permission: 'accounts-admin',
    params: AccountSyncPullParams,
    handler: async () => {
      throw new Error('not-implemented: accounts.syncPull')
    }
  })
]
