import type { GlobalSettings } from '../../../shared/settings/global-settings-types'

/** Settings the fork reads through the runtime store. */
export type RuntimeStoreForkSettings = Partial<
  Pick<
    GlobalSettings,
    | 'accountNames'
    | 'accountSyncMeta'
    | 'computerAwakeMode'
    | 'keepComputerAwakeWhileAgentsRun'
    | 'jobScheduler'
    | 'emptyWorkspaceSurface'
    | 'managedAccountDisplayNames'
  >
>
