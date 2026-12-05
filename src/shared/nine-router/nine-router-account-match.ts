import type { NineRouterAccount } from './nine-router-contract'

/**
 * 9router and Orca share no account id (its connection id is its own), and the summary never
 * carries an email (a label with "@" arrives masked as "g***"). The one key they share is the name
 * the user gave the account, so a match is: same provider and the same normalized name, and only
 * when that name is unique on both sides. A masked, empty or ambiguous name never matches, and
 * that account keeps its native reading.
 */
export function normalizeNineRouterLabel(label: string): string {
  return label
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
}

type MatchProvider = 'claude' | 'codex'

export type NineRouterMatchCandidate = {
  /** The caller's own key for the account (a chip id, a saved account id). */
  key: string
  provider: MatchProvider
  label: string | undefined
}

function usableKey(label: string | undefined): string | null {
  if (!label || label.includes('*')) {
    return null
  }
  return normalizeNineRouterLabel(label) || null
}

function uniqueKeys<T>(items: readonly T[], keyOf: (item: T) => string | null): Map<string, T> {
  const seen = new Map<string, T[]>()
  for (const item of items) {
    const key = keyOf(item)
    if (key !== null) {
      seen.set(key, [...(seen.get(key) ?? []), item])
    }
  }
  const unique = new Map<string, T>()
  for (const [key, list] of seen) {
    if (list.length === 1) {
      unique.set(key, list[0]!)
    }
  }
  return unique
}

/** candidate key → the 9router account it stands for; absent when nothing safely matches. */
export function matchNineRouterAccounts(
  candidates: readonly NineRouterMatchCandidate[],
  accounts: readonly NineRouterAccount[]
): Map<string, NineRouterAccount> {
  const matches = new Map<string, NineRouterAccount>()
  for (const provider of ['claude', 'codex'] as const) {
    const mine = uniqueKeys(
      candidates.filter((c) => c.provider === provider),
      (c) => usableKey(c.label)
    )
    const theirs = uniqueKeys(
      accounts.filter((a) => a.provider === provider),
      (a) => usableKey(a.label)
    )
    for (const [label, candidate] of mine) {
      const account = theirs.get(label)
      if (account) {
        matches.set(candidate.key, account)
      }
    }
  }
  return matches
}
