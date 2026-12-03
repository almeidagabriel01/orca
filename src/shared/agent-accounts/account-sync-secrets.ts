import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import type { SyncedAccountProvider } from './account-sync-manifest'

// Why: secrets travel beside the manifest, never inside it. They are held in memory
// only: never logged, never put in settings, never echoed back in an RPC result.

export type AccountSecret = {
  provider: SyncedAccountProvider
  /** Managed account id, same as the manifest entry. */
  accountId: string
  /** Raw file contents: Claude `.credentials.json` JSON or Codex `auth.json`. */
  contents: string
  /** Token freshness (see secretFreshness); the newer one wins on both hosts. */
  updatedAt: number
}

export type AccountSecretsPayload = { version: 1; secrets: AccountSecret[] }

export type AccountSecretOutcome = {
  provider: SyncedAccountProvider
  accountId: string
  status: 'written' | 'unchanged' | 'older' | 'no-account' | 'unsupported' | 'invalid'
}

export const AccountSecretsPayloadSchema = lazyZodSchema(() =>
  z.object({
    version: z.literal(1),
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
