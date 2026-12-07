import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import type { SyncedAccountProvider } from './account-sync-manifest'

// Why: secrets travel beside the manifest, never inside it. They are held in memory
// only: never logged, never put in settings, never echoed back in an RPC result.

export const CLAUDE_SYSTEM_DEFAULT_SYNC_ID = '__system__'
export const CLAUDE_REFRESH_MARGIN_MS = 30 * 60_000

export type AccountSecret = {
  provider: SyncedAccountProvider
  /** Managed account id, or CLAUDE_SYSTEM_DEFAULT_SYNC_ID for the host's default Claude login. */
  accountId: string
  /** Raw file contents: Claude `.credentials.json` JSON or Codex `auth.json`. */
  contents: string
  /** Token freshness (see secretFreshness); the newer one wins on both hosts. */
  updatedAt: number
}

export type AccountSecretSyncRole = 'owner' | 'follower'

export type AccountSecretsPayload = {
  version: 1
  /** Follower hosts receive access-only Claude credentials so only the owner rotates refresh tokens. */
  role?: AccountSecretSyncRole
  secrets: AccountSecret[]
}

export type AccountSecretOutcome = {
  provider: SyncedAccountProvider
  accountId: string
  status:
    | 'written'
    | 'unchanged'
    | 'older'
    | 'no-account'
    | 'unsupported'
    | 'invalid'
    | 'identity-mismatch'
}

export const AccountSecretsPayloadSchema = lazyZodSchema(() =>
  z.object({
    version: z.literal(1),
    role: z.enum(['owner', 'follower']).optional(),
    secrets: z.array(
      z.object({
        provider: z.enum(['claude', 'codex']),
        accountId: z.string().min(1),
        contents: z.string().min(1),
        updatedAt: z.number().int().nonnegative()
      })
    )
  })
)

/**
 * Freshness of a credential file. Claude: the access token expiry moves forward on every
 * refresh. Codex: `last_refresh` in auth.json. Falls back to the file mtime.
 */
const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : null

export function secretFreshness(
  provider: SyncedAccountProvider,
  contents: string,
  mtimeMs: number
): number {
  try {
    const json = asRecord(JSON.parse(contents))
    if (provider === 'claude') {
      const expiresAt = asRecord(json?.claudeAiOauth)?.expiresAt
      if (typeof expiresAt === 'number') {
        return Math.trunc(expiresAt)
      }
    } else if (typeof json?.last_refresh === 'string') {
      const parsed = Date.parse(json.last_refresh)
      if (Number.isFinite(parsed)) {
        return parsed
      }
    }
  } catch {
    // Not JSON: the receiver rejects it as invalid.
  }
  return Math.trunc(mtimeMs)
}

export function isValidSecretContents(contents: string): boolean {
  try {
    const parsed: unknown = JSON.parse(contents)
    return typeof parsed === 'object' && parsed !== null
  } catch {
    return false
  }
}

function readClaudeOauthRecord(contents: string): Record<string, unknown> | null {
  try {
    const json = asRecord(JSON.parse(contents))
    return asRecord(json?.claudeAiOauth)
  } catch {
    return null
  }
}

export function hasClaudeRefreshToken(contents: string): boolean {
  const oauth = readClaudeOauthRecord(contents)
  return typeof oauth?.refreshToken === 'string' && oauth.refreshToken.length > 0
}

/** Strips single-use refresh tokens before sending Claude credentials to a follower host. */
export function stripClaudeRefreshToken(contents: string): string {
  try {
    const json = asRecord(JSON.parse(contents))
    const oauth = asRecord(json?.claudeAiOauth)
    if (!json || !oauth) {
      return contents
    }
    const { refreshToken: _rt, refreshTokenExpiresAt: _rte, ...rest } = oauth
    return JSON.stringify({ ...json, claudeAiOauth: rest })
  } catch {
    return contents
  }
}

export function claudeSecretIdentity(contents: string): string | null {
  const oauth = readClaudeOauthRecord(contents)
  const account = typeof oauth?.accountUuid === 'string' ? oauth.accountUuid.trim() : ''
  if (account) {
    return `acct:${account}`
  }
  const org = typeof oauth?.organizationUuid === 'string' ? oauth.organizationUuid.trim() : ''
  return org ? `org:${org}` : null
}

export function claudeSecretNeedsRefresh(
  contents: string,
  nowMs: number,
  marginMs: number = CLAUDE_REFRESH_MARGIN_MS
): boolean {
  const oauth = readClaudeOauthRecord(contents)
  if (!oauth || typeof oauth.refreshToken !== 'string' || !oauth.refreshToken) {
    return false
  }
  return typeof oauth.expiresAt !== 'number' || oauth.expiresAt - nowMs <= marginMs
}
