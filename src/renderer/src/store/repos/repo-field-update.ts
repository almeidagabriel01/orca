import type { Repo } from '../../../../shared/repository/repo-types'

/** `null` drops a field the host clears; `undefined` keeps it. */
export function applyRepoFieldUpdate<K extends OptionalRepoField>(
  repo: Repo,
  key: K,
  value: Repo[K] | null | undefined
): Repo {
  const next = { ...repo }
  if (value === null) {
    delete next[key]
  } else if (value !== undefined) {
    next[key] = value
  }
  return next
}

type OptionalRepoField = {
  [K in keyof Repo]-?: undefined extends Repo[K] ? K : never
}[keyof Repo]
