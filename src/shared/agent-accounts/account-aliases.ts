// Why: each host mints its own id for the same login, so account sync also matches by
// (provider, email). Pure and order-independent: both hosts derive the same groups.

export type AliasCandidate = {
  id: string
  email?: string | null
  /** Claude organization uuid or Codex workspace id; null or absent when unknown (a synced copy). */
  organization?: string | null
}

export const normalizeAccountEmail = (email: string | null | undefined): string | null =>
  email?.trim().toLowerCase() || null

/**
 * Groups accounts of ONE provider that are the same login: equal normalized email, and no two
 * different known organizations (an unknown organization joins only when there is a single known
 * one; with two or more it is ambiguous and stays alone). No email means the account matches only
 * itself. Every group is sorted by id, so `group[0]` is the deterministic canonical account.
 */
export function accountAliasGroups<T extends AliasCandidate>(accounts: readonly T[]): T[][] {
  const byEmail = new Map<string, T[]>()
  const groups: T[][] = []
  for (const account of [...accounts].sort((a, b) => a.id.localeCompare(b.id))) {
    const email = normalizeAccountEmail(account.email)
    if (email === null) {
      groups.push([account])
    } else {
      byEmail.set(email, [...(byEmail.get(email) ?? []), account])
    }
  }
  for (const sameEmail of byEmail.values()) {
    const orgs = new Set(sameEmail.flatMap((a) => (a.organization ? [a.organization] : [])))
    if (orgs.size <= 1) {
      groups.push(sameEmail)
      continue
    }
    for (const org of orgs) {
      groups.push(sameEmail.filter((a) => a.organization === org))
    }
    groups.push(...sameEmail.filter((a) => !a.organization).map((a) => [a]))
  }
  return groups.sort((a, b) => a[0]!.id.localeCompare(b[0]!.id))
}

/** The canonical id for `id` (itself when it has no alias); resolves an old id to the surviving one. */
export function resolveAccountAlias(accounts: readonly AliasCandidate[], id: string): string {
  const group = accountAliasGroups(accounts).find((g) => g.some((a) => a.id === id))
  return group?.[0]?.id ?? id
}

/**
 * What a roster shows for one provider: one row per login. Aliases collapse into the active
 * account, else one that holds its credential (a synced copy has none), else the smallest id.
 * With `systemEmail`, a saved account on the System default's login collapses into it too: the
 * active side keeps the row (`hideSystemDefault` says the saved account kept it).
 */
export function collapseAccountLogins<T extends { id: string; email?: string | null }>(
  accounts: readonly T[],
  options: {
    activeId: string | null
    organizationOf: (account: T) => string | null | undefined
    isUsable: (account: T) => boolean
    systemEmail?: string | null
  }
): { accounts: T[]; hideSystemDefault: boolean } {
  const { activeId, organizationOf, isUsable } = options
  const kept = new Set(
    accountAliasGroups(
      accounts.map((a) => ({
        account: a,
        id: a.id,
        email: a.email,
        organization: organizationOf(a)
      }))
    ).map(
      (group) =>
        (
          group.find((m) => m.id === activeId) ??
          group.find((m) => isUsable(m.account)) ??
          group[0]!
        ).id
    )
  )
  const system = normalizeAccountEmail(options.systemEmail)
  const standsForSystem = system
    ? accounts.find((a) => kept.has(a.id) && normalizeAccountEmail(a.email) === system)
    : undefined
  if (standsForSystem && activeId === null) {
    kept.delete(standsForSystem.id)
  }
  return {
    accounts: accounts.filter((a) => kept.has(a.id)),
    hideSystemDefault: !!standsForSystem && activeId !== null
  }
}
