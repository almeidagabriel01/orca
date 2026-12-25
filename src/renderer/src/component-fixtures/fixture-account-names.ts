// Fixtures' stand-in for a host whose accounts carry nicknames, for the account-name screens.
import type {
  ClaudeRateLimitAccountsState,
  CodexRateLimitAccountsState
} from '../../../shared/agent-accounts/managed-account-types'

const stamp = { createdAt: 0, updatedAt: 0, lastAuthenticatedAt: 0 }

/** The computer's own login ("Pallas") is the default; the saved account is called "Borage". */
export const namedClaudeAccounts: ClaudeRateLimitAccountsState = {
  accounts: [
    {
      id: 'claude-garrett',
      email: 'garrett.ashford@example.com',
      displayName: 'Borage',
      authMethod: 'subscription-oauth',
      ...stamp
    }
  ],
  activeAccountId: null,
  systemDefaultEmail: 'gordon@example.com',
  systemDefaultDisplayName: 'Pallas'
}

/** The computer's own login ("Pasture") is the default; the saved account is called "Ops". */
export const namedCodexAccounts: CodexRateLimitAccountsState = {
  accounts: [
    {
      id: 'codex-ops',
      email: 'ops@example.com',
      displayName: 'Ops',
      managedHomeRuntime: 'host',
      ...stamp
    }
  ],
  activeAccountId: null,
  systemDefault: {
    hasAuth: true,
    authKind: 'oauth',
    email: 'dev@example.com',
    providerAccountId: null,
    workspaceLabel: null
  },
  systemDefaultDisplayName: 'Pasture'
}
