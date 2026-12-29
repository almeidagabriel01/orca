import {
  NineRouterAccountParams,
  NineRouterSettingsParams
} from '../../../../../shared/rpc-contract/accounts/accounts-params'
import { changeNineRouter, readNineRouterStatus } from '../../../../nine-router/nine-router-control'
import { defineMethod, notShared } from '../../core'
import type { RpcResultByMethod } from '#shared/rpc-contract/rpc-result-by-method'

// The 9router of the host that runs the agents; its API key never leaves that host.
export const NINE_ROUTER_METHODS = [
  defineMethod({
    name: 'accounts.nineRouterStatus',
    ...notShared('workspace'),
    callers: { phone: 'refused', teammate: 'refused' },
    params: null,
    handler: async (_, { runtime }): Promise<RpcResultByMethod['accounts.nineRouterStatus']> =>
      readNineRouterStatus(runtime.parts.host.requireStore().getSettings().nineRouterBaseUrl)
  }),
  defineMethod({
    name: 'accounts.nineRouterSettings',
    ...notShared('accounts-admin'),
    callers: { phone: 'refused', teammate: 'refused' },
    params: NineRouterSettingsParams,
    handler: async (
      params,
      { runtime }
    ): Promise<RpcResultByMethod['accounts.nineRouterSettings']> =>
      changeNineRouter(
        runtime.parts.host.requireStore().getSettings().nineRouterBaseUrl,
        'settings',
        params
      )
  }),
  defineMethod({
    name: 'accounts.nineRouterAccount',
    ...notShared('accounts-admin'),
    callers: { phone: 'refused', teammate: 'refused' },
    params: NineRouterAccountParams,
    handler: async (
      { id, active },
      { runtime }
    ): Promise<RpcResultByMethod['accounts.nineRouterAccount']> =>
      changeNineRouter(
        runtime.parts.host.requireStore().getSettings().nineRouterBaseUrl,
        `accounts/${encodeURIComponent(id)}`,
        { active }
      )
  })
]
