import { AGENT_CHAT_SYSTEM_ACCOUNT } from '../../../../shared/agent-launch/accounts/agent-chat-account-choice'
import {
  getSystemCodexHomePath,
  syncSystemCodexResourcesIntoManagedHome
} from '../../../codex/configuration/homes/codex-home-paths'
import { syncSystemConfigIntoManagedCodexHome } from '../../../codex/configuration/settings/codex-config-mirror'
import { launchAccountFencedError } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import { ManagedCodexHomeTemporarilyUnavailableError } from '../../managed-homes/host-codex-managed-home-ownership'
import type { Store } from '../../../persistence/loading-store/store'
import type { CodexRuntimeHomeParts } from '../runtime-home-service-parts'
import type { CodexHomeLaunchOptions } from '../runtime-home-service-types'
import { isCodexHistorySharedAcrossAccounts } from './codex-history-sharing'
import { assertStableHostLaunchHome } from './runtime-home-launch-fencing'
import { getWslManagedHomePath } from '../wsl/wsl-managed-accounts'

export const CODEX_CHAT_ACCOUNT_MISSING_MESSAGE =
  "That Codex account isn't on this host anymore. Pick another account for this chat."

/** Launches a chat on its own Codex account, whatever account the host selects. */
export class ChatAccountCodexHomes {
  constructor(
    private readonly store: Pick<Store, 'getSettings'>,
    private readonly parts: Pick<CodexRuntimeHomeParts, 'selection' | 'history' | 'historyPasses'>
  ) {}

  /** A chat's own account's home, read without touching the host's selection; null is the real
   *  ~/.codex (`system`). An unusable account refuses rather than falling back to another login. */
  async resolve(accountId: string): Promise<string | null> {
    if (accountId === AGENT_CHAT_SYSTEM_ACCOUNT) {
      return null
    }
    const account = this.store
      .getSettings()
      .codexManagedAccounts.find((saved) => saved.id === accountId)
    if (!account || getWslManagedHomePath(account)) {
      throw new Error(CODEX_CHAT_ACCOUNT_MISSING_MESSAGE)
    }
    const resolved = await this.parts.selection.resolveHomeAsync(account)
    if (resolved.kind === 'indeterminate') {
      throw new ManagedCodexHomeTemporarilyUnavailableError()
    }
    if (resolved.kind === 'untrusted') {
      throw new Error(CODEX_CHAT_ACCOUNT_MISSING_MESSAGE)
    }
    return resolved.homePath
  }

  /** Prepares a chat's own account's home as a pinned resume does: resources, config and history.
   *  A replayed start (`assertHome`) is fenced to the login it first launched on. */
  async prepare(accountId: string, options?: CodexHomeLaunchOptions): Promise<string | null> {
    const resolveHome = () => this.resolve(accountId)
    const home = options?.assertHome
      ? (
          await assertStableHostLaunchHome({
            assertHome: options.assertHome,
            resolveReadOnly: async () => ({ homePath: await resolveHome(), selfContained: null })
          })
        ).homePath
      : await resolveHome()
    if (home === null) {
      return null
    }
    if (options?.reusePreparedLaunch) {
      const shared = isCodexHistorySharedAcrossAccounts(this.store.getSettings())
      if (!this.parts.historyPasses.isPreparedForLaunch(home, shared)) {
        throw launchAccountFencedError()
      }
      return home
    }
    syncSystemCodexResourcesIntoManagedHome(home)
    ;(options?.deferConfigSync ?? syncSystemConfigIntoManagedCodexHome)({
      runtimeHomePath: home,
      systemHomePath: getSystemCodexHomePath()
    })
    await this.parts.history.prepare(home, { forLaunch: true })
    return home
  }
}
