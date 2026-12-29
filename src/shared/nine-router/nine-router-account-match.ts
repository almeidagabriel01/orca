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
  /** Stable saved-account identity used by a manual Settings mapping. */
  aliasKey?: string
}

function usableKey(label: string | undefined): string | null {
  if (!label || label.includes('*')) {
    return null
  }
  return normalizeNineRouterLabel(label) || null
}

/** candidate key → the 9router account it stands for; absent when nothing safely matches. */
export function matchNineRouterAccounts<
  Account extends Pick<NineRouterAccount, 'id' | 'provider' | 'label'>
>(
  candidates: readonly NineRouterMatchCandidate[],
  accounts: readonly Account[],
  aliases: Readonly<Record<string, string>> | undefined = undefined
): Map<string, Account> {
  const matches = new Map<string, Account>()
  for (const provider of ['claude', 'codex'] as const) {
    const mine = candidates
      .filter((candidate) => candidate.provider === provider)
      .map((candidate) => ({ candidate, label: usableKey(candidate.label) }))
    const theirs = accounts
      .filter((account) => account.provider === provider)
      .map((account) => ({ account, label: usableKey(account.label) }))

    for (const { candidate, label } of mine) {
      const alias = candidate.aliasKey ? aliases?.[candidate.aliasKey] : undefined
      const manuallySelected = alias
        ? theirs.find(({ account }) => account.id === alias)?.account
        : undefined
      if (manuallySelected) {
        matches.set(candidate.key, manuallySelected)
        continue
      }
      if (!label) {
        continue
      }
      const exact = theirs.filter((entry) => entry.label === label)
      const reverseExact = mine.filter((entry) => entry.label === label)
      if (exact.length === 1 && reverseExact.length === 1) {
        matches.set(candidate.key, exact[0]!.account)
        continue
      }
      const compatible = theirs.filter(
        (entry) =>
          entry.label &&
          (entry.label === label || entry.label.includes(label) || label.includes(entry.label))
      )
      if (compatible.length !== 1) {
        continue
      }
      const account = compatible[0]!
      const reverseMatches = mine.filter(
        (entry) =>
          entry.label &&
          (entry.label === account.label ||
            entry.label.includes(account.label!) ||
            account.label!.includes(entry.label))
      )
      if (reverseMatches.length === 1) {
        matches.set(candidate.key, account.account)
      }
    }
  }
  return matches
}
