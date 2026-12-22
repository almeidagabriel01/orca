import type { Store } from '../persistence/loading-store/store'
import { CodexRuntimeHomeChatAccount } from './runtime-home/routing/runtime-home-chat-account'

export class CodexRuntimeHomeService extends CodexRuntimeHomeChatAccount {
  constructor(store: Store) {
    super(store)
    this.safeRecoverInterruptedRuntimeAuthOperation()
    this.safeMigrateLegacySharedAuth()
    this.safeMigrateLegacyManagedState()
    this.safeMigrateLegacyActiveHomePointer()
    this.initializeLastSyncedState()
    this.safeSyncForCurrentSelection()
  }
}
