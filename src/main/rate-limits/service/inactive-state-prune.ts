/** Drops cache and in-flight entries whose account is no longer in the resolver's current list. */
export function pruneInactiveAccountState(
  accounts: readonly { id: string }[],
  cache: Map<string, unknown>,
  fetching: Set<string>
): void {
  const currentIds = new Set(accounts.map((account) => account.id))
  for (const accountId of cache.keys()) {
    if (!currentIds.has(accountId)) {
      cache.delete(accountId)
    }
  }
  for (const accountId of fetching) {
    if (!currentIds.has(accountId)) {
      fetching.delete(accountId)
    }
  }
}
