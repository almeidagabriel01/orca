import type {
  ClaudeManagedAccount,
  ClaudeManagedAccountSummary,
  ClaudeRateLimitAccountsState
} from '../../../shared/agent-accounts/managed-account-types'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { SYSTEM_DEFAULT_ACCOUNT_NAME_KEY } from '../../../shared/agent-accounts/managed-account-display-names'
import { setStoredAccountName } from '../../agent-accounts/stored-account-names'
import { withClaudeAccountNames } from './claude-account-names'
import type { RateLimitService } from '../../rate-limits/service/rate-limit-service'
import { claudeStateFile, readClaudeFolderLogin } from '../sign-in/claude-account-folder'
import { savedWslClaudeAccountHome } from '../profiles/wsl/claude-profile-wsl-paths'
import { accountHoldsNoLogin } from './claude-account-login-presence'
import type { ClaudeRuntimeAuthService } from '../runtime-auth-service'
import {
  getClaudeSelectionTargetForAccount,
  getClaudeWslSelectionKey,
  getSelectedClaudeAccountIdForTarget,
  normalizeClaudeAccountSelectionTarget,
  normalizeClaudeRuntimeSelection,
  pruneInvalidClaudeRuntimeSelection,
  removeClaudeAccountIdFromSelection,
  setSelectedClaudeAccountIdForTarget,
  type ClaudeAccountSelectionTarget
} from './runtime-selection'
import { hostSystemDefaultUsageId } from '../../../shared/agent-accounts/host-system-default-usage'
import {
  claudeSelectionApplier,
  type ClaudeSelectionOutcome
} from './claude-account-selection-sync'

export const CLAUDE_ACCOUNT_NEEDS_SIGN_IN_MESSAGE =
  'Sign in to this Claude account again before selecting it.'

export const CLAUDE_ACCOUNT_FOLDER_IN_USE_MESSAGE =
  "Orca couldn't delete this Claude account's folder. Quit any Claude running in this account, then remove it again."

export type ClaudeAccountSettings = Pick<
  GlobalSettings,
  | 'claudeManagedAccounts'
  | 'activeClaudeManagedAccountId'
  | 'activeClaudeManagedAccountIdsByRuntime'
  | 'managedAccountDisplayNames'
  | 'accountNames'
>

export type ClaudeAccountStore = {
  getSettings: () => ClaudeAccountSettings
  updateSettings: (
    patch: Partial<ClaudeAccountSettings>,
    options?: { notifyListeners?: boolean }
  ) => unknown
}

export type ClaudeAccountRuntime = Pick<
  ClaudeRuntimeAuthService,
  'syncForCurrentSelection' | 'publishAll' | 'removeAccountFolder' | 'prepareAccountFolder'
> & {
  router: Pick<
    ClaudeRuntimeAuthService['router'],
    | 'accountHome'
    | 'userConfigDir'
    | 'systemDefaultHome'
    | 'copiedLoginIntoSystemDefault'
    | 'coveredBySystemDefault'
  >
}

export type ClaudeAccountUsage = Pick<
  RateLimitService,
  'evictInactiveClaudeCache' | 'refreshForClaudeAccountChange'
>

export class ClaudeAccountSelection {
  constructor(
    private readonly store: ClaudeAccountStore,
    private readonly rateLimits: ClaudeAccountUsage,
    private readonly runtimeAuth: ClaudeAccountRuntime,
    /** A saved selection reached new launches (`moved`: running agents may need to follow it). */
    private readonly selectionApplied: (outcome: ClaudeSelectionOutcome) => void = () => {}
  ) {}

  /** Saves and publishes a selection, restoring the earlier one on failure. */
  private readonly applySelection = claudeSelectionApplier(
    () => this.runtimeAuth,
    (patch) => this.saveSettings(patch),
    (outcome) => this.selectionApplied(outcome)
  )

  list(): ClaudeRateLimitAccountsState {
    this.pruneSelection()
    const settings = this.store.getSettings()
    const selection = normalizeClaudeRuntimeSelection(settings)
    const accounts = settings.claudeManagedAccounts
      .map((account): ClaudeManagedAccountSummary => {
        try {
          return this.summarize(account)
        } catch (error) {
          console.warn('[claude-accounts] Could not read account folder:', error)
          return { ...this.savedSummary(account), needsSignIn: true }
        }
      })
      .sort((a, b) => b.updatedAt - a.updatedAt)
    // Throttle parsing of the large, frequently rewritten personal state file. Read even without
    // saved accounts: System default's name is keyed by its login.
    const systemLogin = this.systemLogin(5_000)
    const systemDefault = accounts.length > 0 ? systemLogin : null
    const state: ClaudeRateLimitAccountsState = {
      accounts,
      activeAccountId: selection.host,
      activeAccountIdsByRuntime: selection,
      ...(accounts.length > 0
        ? { systemDefaultHome: this.runtimeAuth.router.systemDefaultHome() }
        : {}),
      ...(systemDefault ? { systemDefaultEmail: systemDefault.email } : {}),
      ...(systemDefault?.organizationUuid
        ? { systemDefaultOrganizationUuid: systemDefault.organizationUuid }
        : {}),
      ...(systemDefault && this.runtimeAuth.router.copiedLoginIntoSystemDefault()
        ? { systemDefaultMayBeCopied: true }
        : {})
    }
    return withClaudeAccountNames(this.store, state, systemLogin)
  }

  private systemLogin(maxAgeMs = 0): ReturnType<typeof readClaudeFolderLogin> {
    return readClaudeFolderLogin(claudeStateFile(this.runtimeAuth.router.userConfigDir()), maxAgeMs)
  }

  private summarize(account: ClaudeManagedAccount): ClaudeManagedAccountSummary {
    const summary = this.savedSummary(account)
    if (account.managedAuthRuntime === 'wsl') {
      // Avoid starting stopped distros; only legacy layouts are known to need sign-in.
      return savedWslClaudeAccountHome(account) ? summary : { ...summary, needsSignIn: true }
    }
    const home = this.runtimeAuth.router.accountHome(account.id)
    const login = readClaudeFolderLogin(claudeStateFile(home))
    if (login) {
      return {
        ...summary,
        home,
        email: login.email,
        organizationUuid: login.organizationUuid,
        organizationName: login.organizationName
      }
    }
    // A synced account waits for its own credential; System default must not stand in for it.
    if (account.awaitingCredential) {
      return { ...summary, home, needsSignIn: true }
    }
    // Allow System default to supply the login until the account signs in separately.
    return this.runtimeAuth.router.coveredBySystemDefault(account.id)
      ? { ...summary, home, runsOnSystemDefault: true }
      : { ...summary, home, needsSignIn: true }
  }

  private savedSummary(account: ClaudeManagedAccount): ClaudeManagedAccountSummary {
    return {
      id: account.id,
      email: account.email,
      managedAuthRuntime: account.managedAuthRuntime ?? 'host',
      wslDistro: account.wslDistro ?? null,
      authMethod: account.authMethod ?? 'unknown',
      organizationUuid: account.organizationUuid ?? null,
      organizationName: account.organizationName ?? null,
      createdAt: account.createdAt,
      updatedAt: account.updatedAt,
      lastAuthenticatedAt: account.lastAuthenticatedAt,
      ...(account.awaitingCredential ? { awaitingCredential: true as const } : {})
    }
  }

  async remove(accountId: string): Promise<ClaudeRateLimitAccountsState> {
    const account = this.requireAccount(accountId)
    const settings = this.store.getSettings()
    const target = getClaudeSelectionTargetForAccount(account)
    const wasSelected = getSelectedClaudeAccountIdForTarget(settings, target) === accountId
    const nextSelection = removeClaudeAccountIdFromSelection(
      normalizeClaudeRuntimeSelection(settings),
      accountId
    )
    // Stop new launches from selecting the folder before deleting it.
    await this.applySelection(settings, target, {
      activeClaudeManagedAccountId:
        settings.activeClaudeManagedAccountId === accountId ? null : nextSelection.host,
      activeClaudeManagedAccountIdsByRuntime: nextSelection
    })
    this.selectionApplied(wasSelected ? 'moved' : 'unchanged')
    try {
      await this.runtimeAuth.removeAccountFolder(accountId, target)
    } catch (error) {
      // Keep the account available to retry folder deletion.
      console.warn('[claude-accounts] Could not delete the account folder:', error)
      throw new Error(CLAUDE_ACCOUNT_FOLDER_IN_USE_MESSAGE)
    }
    // Re-read after the folder delete. The login's name stays: it is global, not this row's.
    const remaining = this.store.getSettings()
    this.saveSettings({
      claudeManagedAccounts: remaining.claudeManagedAccounts.filter(
        (entry) => entry.id !== accountId
      )
    })
    // Removing the last account also removes the selection file.
    await this.runtimeAuth.syncForCurrentSelection(target)
    this.rateLimits.evictInactiveClaudeCache(accountId)
    this.refreshUsage(wasSelected ? accountId : undefined, target)
    return this.list()
  }

  /** Names only; the account's record, sign-in and selection stay untouched. */
  rename(accountId: string, displayName: string | null): ClaudeRateLimitAccountsState {
    // Keyed by the login the row shows, so this host's display and the name always agree.
    const login =
      accountId === SYSTEM_DEFAULT_ACCOUNT_NAME_KEY
        ? this.systemLogin()
        : this.list().accounts.find((account) => account.id === accountId)
    if (accountId !== SYSTEM_DEFAULT_ACCOUNT_NAME_KEY && !login) {
      this.requireAccount(accountId)
    }
    setStoredAccountName(
      this.store,
      'claude',
      { email: login?.email, organization: login?.organizationUuid },
      displayName
    )
    return this.list()
  }

  async select(
    accountId: string | null,
    target?: ClaudeAccountSelectionTarget
  ): Promise<ClaudeRateLimitAccountsState> {
    let effectiveTarget = target
    if (accountId !== null) {
      const account = this.requireAccount(accountId)
      const accountTarget = getClaudeSelectionTargetForAccount(account)
      const requested = normalizeClaudeAccountSelectionTarget(target ?? accountTarget)
      const owned = normalizeClaudeAccountSelectionTarget(accountTarget)
      if (
        requested.runtime !== owned.runtime ||
        (requested.wslDistro !== null &&
          getClaudeWslSelectionKey(requested.wslDistro) !==
            getClaudeWslSelectionKey(owned.wslDistro))
      ) {
        throw new Error('That Claude account belongs to a different runtime.')
      }
      // CLI and paired clients bypass the renderer's sign-in check. An identity file alone can't
      // start Claude, and chats follow the selection on their next start.
      const summary = this.summarize(account)
      if (
        summary.needsSignIn ||
        (summary.home && !summary.runsOnSystemDefault && (await accountHoldsNoLogin(summary.home)))
      ) {
        throw new Error(CLAUDE_ACCOUNT_NEEDS_SIGN_IN_MESSAGE)
      }
      effectiveTarget = accountTarget
    }
    const previous = this.store.getSettings()
    const outgoingAccountId = getSelectedClaudeAccountIdForTarget(previous, effectiveTarget)
    const nextSelection = setSelectedClaudeAccountIdForTarget(
      normalizeClaudeRuntimeSelection(previous),
      accountId,
      effectiveTarget
    )
    await this.applySelection(previous, effectiveTarget, {
      activeClaudeManagedAccountId:
        effectiveTarget?.runtime === 'wsl' ? nextSelection.host : accountId,
      activeClaudeManagedAccountIdsByRuntime: nextSelection
    })
    this.selectionApplied('moved')
    // Keep System default's last reading on its row, as an outgoing saved account's is kept.
    this.refreshUsage(
      outgoingAccountId ?? hostSystemDefaultUsageId('claude', effectiveTarget),
      effectiveTarget
    )
    return this.list()
  }

  /** Usage failures must not undo account changes. */
  refreshUsage(
    outgoingAccountId: string | null | undefined,
    target: ClaudeAccountSelectionTarget | undefined
  ): void {
    void this.rateLimits
      .refreshForClaudeAccountChange(outgoingAccountId ?? undefined, target)
      .catch((error: unknown) =>
        console.warn('[claude-accounts] Usage unavailable after account change:', error)
      )
  }

  findAccount(accountId: string): ClaudeManagedAccount | undefined {
    return this.store.getSettings().claudeManagedAccounts.find((entry) => entry.id === accountId)
  }

  requireAccount(accountId: string): ClaudeManagedAccount {
    const account = this.findAccount(accountId)
    if (!account) {
      throw new Error('That Claude account no longer exists.')
    }
    return account
  }

  // Notify every window of selections made by the CLI, paired clients, or other windows.
  saveSettings(patch: Partial<ClaudeAccountSettings>): void {
    this.store.updateSettings(patch, { notifyListeners: true })
  }

  private pruneSelection(): void {
    const settings = this.store.getSettings()
    const current = normalizeClaudeRuntimeSelection(settings)
    const next = pruneInvalidClaudeRuntimeSelection(current, settings.claudeManagedAccounts)
    if (
      next.host !== settings.activeClaudeManagedAccountId ||
      JSON.stringify(next) !== JSON.stringify(current)
    ) {
      this.store.updateSettings({
        activeClaudeManagedAccountId: next.host,
        activeClaudeManagedAccountIdsByRuntime: next
      })
    }
  }
}
