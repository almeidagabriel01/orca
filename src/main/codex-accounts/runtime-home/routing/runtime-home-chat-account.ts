import { AGENT_CHAT_SYSTEM_ACCOUNT } from '../../../../shared/agent-launch/accounts/agent-chat-account-choice'
import {
  getSystemCodexHomePath,
  syncSystemCodexResourcesIntoManagedHome
} from '../../../codex/configuration/homes/codex-home-paths'
import { syncSystemConfigIntoManagedCodexHome } from '../../../codex/configuration/settings/codex-config-mirror'
import { launchAccountFencedError } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import { ManagedCodexHomeTemporarilyUnavailableError } from '../../managed-homes/host-codex-managed-home-ownership'
import type { CodexHomeLaunchOptions } from '../runtime-home-service-types'
import { isCodexHistorySharedAcrossAccounts } from './codex-history-sharing'
import { assertStableHostLaunchHome } from './runtime-home-launch-fencing'
import { getWslManagedHomePath } from '../wsl/wsl-managed-accounts'
import { CodexRuntimeHomeLaunch } from './runtime-home-service-launch'
import type { CodexAccountSelectionTarget } from '../../../../shared/agent-accounts/codex/codex-selection-lane'

export const CODEX_CHAT_ACCOUNT_MISSING_MESSAGE =
  "That Codex account isn't on this host anymore. Pick another account for this chat."

/** Launches a chat on its own Codex account, whatever account the host selects. */
export abstract class CodexRuntimeHomeChatAccount extends CodexRuntimeHomeLaunch {
  override async prepareForCodexLaunchAsync(
    target?: CodexAccountSelectionTarget,
    launchEnv?: NodeJS.ProcessEnv,
    options?: CodexHomeLaunchOptions
  ): Promise<string | null> {
    return target?.runtime !== 'wsl' && options?.chatAccountId !== undefined
      ? this.prepareChatAccountCodexHome(options.chatAccountId, options)
      : super.prepareForCodexLaunchAsync(target, launchEnv, options)
  }

  override resolveHostCodexHomePathForLaunchReadOnlyNonBlocking(
    launchEnv?: NodeJS.ProcessEnv,
    chatAccountId?: string
  ): string | null | Promise<string | null> {
    return chatAccountId !== undefined
      ? this.resolveChatAccountCodexHomePath(chatAccountId)
      : super.resolveHostCodexHomePathForLaunchReadOnlyNonBlocking(launchEnv)
  }

  /** A chat's own account's home, read without touching the host's selection; null is the real
   *  ~/.codex (`system`). An unusable account refuses rather than falling back to another login. */
  private async resolveChatAccountCodexHomePath(accountId: string): Promise<string | null> {
    if (accountId === AGENT_CHAT_SYSTEM_ACCOUNT) {
      return null
    }
    const account = this.store
      .getSettings()
      .codexManagedAccounts.find((saved) => saved.id === accountId)
    if (!account || getWslManagedHomePath(account)) {
      throw new Error(CODEX_CHAT_ACCOUNT_MISSING_MESSAGE)
    }
    const resolved = await this.resolveSelfContainedManagedHomeAsync(account)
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
  private async prepareChatAccountCodexHome(
    accountId: string,
    options?: CodexHomeLaunchOptions
  ): Promise<string | null> {
    const resolveHome = () => this.resolveChatAccountCodexHomePath(accountId)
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
      if (!this.accountHistoryPasses.isPreparedForLaunch(home, shared)) {
        throw launchAccountFencedError()
      }
      return home
    }
    syncSystemCodexResourcesIntoManagedHome(home)
    ;(options?.deferConfigSync ?? syncSystemConfigIntoManagedCodexHome)({
      runtimeHomePath: home,
      systemHomePath: getSystemCodexHomePath()
    })
    await this.prepareAccountHistory(home, { forLaunch: true })
    return home
  }
}
