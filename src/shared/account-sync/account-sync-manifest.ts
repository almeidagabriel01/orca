import { z } from 'zod'
import type { PersistedUIState } from '../orca-profiles/persisted-ui-state-types'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { accountAliasGroups } from '../agent-accounts/account-aliases'
import {
  AccountSecretsPayloadSchema,
  type AccountSecretOutcome,
  type AccountSecretsPayload
} from './account-sync-secrets'

// Why: bidirectional Mac<->VPS account sync. The manifest carries identity and
// presentation only: no filesystem paths (host-local) and no secrets (they travel
// in a separate, never-persisted channel).

export type SyncedAccountProvider = 'claude' | 'codex'

export type SyncedAccount = {
  provider: SyncedAccountProvider
  /** Stable across hosts; the managed account id. */
  id: string
  email: string | null
  displayName: string | null
  order: number
  /** Per-account edit counter; informational, merge decides by updatedAt. */
  revision: number
  /** Epoch ms of the last edit of this account (or its removal when deleted). */
  updatedAt: number
  /** Removal marker; kept so a stale host cannot resurrect the account. */
  deleted: boolean
  /** Claude organization uuid or Codex workspace id, when the host knows it; tells two orgs apart. */
  organization?: string | null
  /** Merge output: other ids of the same login (same provider and email) that this entry stands for. */
  aliases?: string[]
}

export type SyncedActiveSelection = {
  provider: SyncedAccountProvider
  /** null = system default login. */
  accountId: string | null
  updatedAt: number
}

export type SyncedUiPreferences = Required<
  Pick<
    PersistedUIState,
    | 'usagePercentageDisplay'
    | 'statusBarUsageMode'
    | 'statusBarUsageAccounts'
    | 'statusBarUsageWindows'
    | 'statusBarShowFable'
    | 'claudeIdleRenewalMinutes'
    | 'statusBarShowAntigravityClaudeGpt'
    | 'statusBarUsageFormat'
    | 'statusBarUsageOrder'
  >
>

export type AccountSyncManifest = {
  version: 1
  accounts: SyncedAccount[]
  active: SyncedActiveSelection[]
  /** Last-writer-wins as a whole block; one toggle set for both machines. */
  ui: { values: Partial<SyncedUiPreferences>; updatedAt: number } | null
}

export type AccountSyncApplyResult = {
  manifest: AccountSyncManifest
  /** Per-account result of the optional secrets in the request; never echoes contents. */
  secretOutcomes?: AccountSecretOutcome[]
}

/** syncPull reply: the host's manifest, plus its credentials only when asked for. */
export type AccountSyncPullResult = {
  manifest: AccountSyncManifest
  secrets?: AccountSecretsPayload
}

export const EMPTY_ACCOUNT_SYNC_MANIFEST: AccountSyncManifest = {
  version: 1,
  accounts: [],
  active: [],
  ui: null
}

const accountKey = (a: Pick<SyncedAccount, 'provider' | 'id'>): string => `${a.provider}:${a.id}`

/** Latest updatedAt wins. On a tie the tombstone wins (removal is only beaten by a strictly newer edit). */
function pickAccount(a: SyncedAccount, b: SyncedAccount): SyncedAccount {
  if (a.updatedAt !== b.updatedAt) {
    return a.updatedAt > b.updatedAt ? a : b
  }
  if (a.deleted !== b.deleted) {
    return a.deleted ? a : b
  }
  return a.revision >= b.revision ? a : b
}

/** Same login under several ids (each host mints its own) collapses into the smallest id. */
function collapseAliases(accounts: SyncedAccount[]): SyncedAccount[] {
  const live = accounts.filter((a) => !a.deleted)
  const rest = accounts.filter((a) => a.deleted)
  for (const provider of ['claude', 'codex'] as const) {
    const mine = live.filter((a) => a.provider === provider)
    for (const group of accountAliasGroups(
      mine.map((a) => ({ ...a, organization: a.organization }))
    )) {
      // Newest edit speaks for the login; a total order keeps the merge commutative.
      const [best] = [...group].sort(
        (a, b) => b.updatedAt - a.updatedAt || b.revision - a.revision || a.id.localeCompare(b.id)
      )
      const canonical = group[0]!.id
      const aliases = [
        ...new Set(
          group.flatMap((a) => [a.id, ...(a.aliases ?? [])]).filter((id) => id !== canonical)
        )
      ].sort()
      const organization = group.find((a) => a.organization)?.organization
      rest.push({
        ...best!,
        id: canonical,
        ...(organization ? { organization } : {}),
        ...(aliases.length > 0 ? { aliases } : {})
      })
    }
  }
  return rest
}

/**
 * Pure, commutative and idempotent merge of two manifests. The result is what both
 * hosts converge to; callers apply the diff against their local accounts.
 */
export function mergeAccountSyncManifests(
  local: AccountSyncManifest,
  remote: AccountSyncManifest
): AccountSyncManifest {
  const byKey = new Map<string, SyncedAccount>()
  for (const account of [...local.accounts, ...remote.accounts]) {
    const key = accountKey(account)
    const prev = byKey.get(key)
    const picked = prev ? pickAccount(prev, account) : account
    const organization = prev?.organization || account.organization
    byKey.set(key, organization ? { ...picked, organization } : picked)
  }
  const collapsed = collapseAliases([...byKey.values()])
  const accounts = collapsed.sort(
    (a, b) => a.provider.localeCompare(b.provider) || a.order - b.order || a.id.localeCompare(b.id)
  )
  // An alias id (or an old selection naming one) resolves to the surviving id.
  const canonicalOf = new Map(
    accounts.flatMap((a) =>
      (a.aliases ?? []).map((id) => [accountKey({ provider: a.provider, id }), a.id])
    )
  )

  const activeByProvider = new Map<SyncedAccountProvider, SyncedActiveSelection>()
  for (const raw of [...local.active, ...remote.active]) {
    const sel =
      raw.accountId === null
        ? raw
        : {
            ...raw,
            accountId:
              canonicalOf.get(accountKey({ provider: raw.provider, id: raw.accountId })) ??
              raw.accountId
          }
    const prev = activeByProvider.get(sel.provider)
    // Tie: keep the lexicographically larger id so both sides pick the same one.
    if (
      !prev ||
      sel.updatedAt > prev.updatedAt ||
      (sel.updatedAt === prev.updatedAt && (sel.accountId ?? '') > (prev.accountId ?? ''))
    ) {
      activeByProvider.set(sel.provider, sel)
    }
  }
  // A removed account cannot stay active, regardless of timestamps.
  const deleted = new Set(accounts.filter((a) => a.deleted).map(accountKey))
  const active = [...activeByProvider.values()]
    .map((sel) =>
      sel.accountId !== null &&
      deleted.has(accountKey({ provider: sel.provider, id: sel.accountId }))
        ? { ...sel, accountId: null }
        : sel
    )
    .sort((a, b) => a.provider.localeCompare(b.provider))

  const ui =
    local.ui && remote.ui
      ? remote.ui.updatedAt > local.ui.updatedAt
        ? remote.ui
        : local.ui
      : (local.ui ?? remote.ui)

  return { version: 1, accounts, active, ui }
}

const SyncedAccountSchema = lazyZodSchema(() =>
  z.object({
    provider: z.enum(['claude', 'codex']),
    id: z.string().min(1),
    email: z.string().nullable(),
    displayName: z.string().nullable(),
    order: z.number().int(),
    revision: z.number().int().nonnegative(),
    updatedAt: z.number().int().nonnegative(),
    deleted: z.boolean(),
    organization: z.string().nullable().optional(),
    aliases: z.array(z.string()).optional()
  })
)

export const AccountSyncManifestSchema = lazyZodSchema(() =>
  z.object({
    version: z.literal(1),
    accounts: z.array(SyncedAccountSchema),
    active: z.array(
      z.object({
        provider: z.enum(['claude', 'codex']),
        accountId: z.string().min(1).nullable(),
        updatedAt: z.number().int().nonnegative()
      })
    ),
    // ui values are re-normalized by the receiver with normalizeStatusBarUsagePreferences.
    ui: z
      .object({
        values: z.record(z.string(), z.unknown()),
        updatedAt: z.number().int().nonnegative()
      })
      .nullable()
  })
)

export const AccountSyncApplyParams = lazyZodSchema(() =>
  z.object({
    manifest: AccountSyncManifestSchema,
    secrets: AccountSecretsPayloadSchema.optional()
  })
)
export const AccountSyncPullParams = lazyZodSchema(() =>
  z.object({
    includeSecrets: z.boolean().optional(),
    refreshExpiring: z.boolean().optional()
  })
)
