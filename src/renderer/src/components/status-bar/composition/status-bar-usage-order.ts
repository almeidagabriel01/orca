import type { UsageRowChip } from './status-bar-usage-chips'

/** Stable key for reordering: provider:accountKey in All-accounts mode, provider otherwise. */
export function getUsageChipOrderKey(chip: UsageRowChip): string {
  if (chip.accountLabel !== undefined && chip.accountKey) {
    return `${chip.p.provider}:${chip.accountKey}`
  }
  return chip.p.provider
}

/**
 * Orders usage chips/rows according to the user's saved order.
 * New or unknown items keep their relative order at the end.
 */
export function orderUsageRowChips(
  chips: readonly UsageRowChip[],
  order: readonly string[]
): UsageRowChip[] {
  if (order.length === 0 || chips.length <= 1) {
    return [...chips]
  }
  const indexByKey = new Map<string, number>()
  const firstProviderIndex = new Map<string, number>()
  order.forEach((key, index) => {
    if (!indexByKey.has(key)) {
      indexByKey.set(key, index)
    }
    const colon = key.indexOf(':')
    const provider = colon === -1 ? key : key.slice(0, colon)
    if (provider && !firstProviderIndex.has(provider)) {
      firstProviderIndex.set(provider, index)
    }
  })

  const rankOf = (chip: UsageRowChip): number => {
    const key = getUsageChipOrderKey(chip)
    const exact = indexByKey.get(key)
    if (exact !== undefined) {
      return exact
    }
    if (chip.accountLabel === undefined) {
      if (chip.accountKey) {
        const accountMatch = indexByKey.get(`${chip.p.provider}:${chip.accountKey}`)
        if (accountMatch !== undefined) {
          return accountMatch
        }
      }
      const providerMatch = firstProviderIndex.get(chip.p.provider)
      if (providerMatch !== undefined) {
        return providerMatch
      }
    } else {
      const providerMatch = indexByKey.get(chip.p.provider)
      if (providerMatch !== undefined) {
        return providerMatch
      }
    }
    return Number.POSITIVE_INFINITY
  }

  return chips
    .map((chip, index) => ({ chip, index, rank: rankOf(chip) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((item) => item.chip)
}

/** Moves `fromKey` to `toKey`'s slot within `visibleKeys`, preserving off-screen saved keys. */
export function reorderUsageKeys(
  visibleKeys: readonly string[],
  fromKey: string,
  toKey: string,
  savedOrder: readonly string[] = []
): string[] | null {
  const fromIndex = visibleKeys.indexOf(fromKey)
  const toIndex = visibleKeys.indexOf(toKey)
  if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) {
    return null
  }
  const next = [...visibleKeys]
  const [moved] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, moved!)
  // An off-screen key, such as a provider still loading, keeps its saved slot.
  const visible = new Set(visibleKeys)
  const kept = [...new Set(savedOrder)].map((key) => (visible.has(key) ? next.shift()! : key))
  return [...kept, ...next]
}

/** Moves `key` one step earlier (-1) or later (+1) in `visibleKeys`. */
export function moveUsageKeyByOffset(
  visibleKeys: readonly string[],
  key: string,
  delta: -1 | 1,
  savedOrder: readonly string[] = []
): string[] | null {
  const index = visibleKeys.indexOf(key)
  const targetIndex = index + delta
  if (index === -1 || targetIndex < 0 || targetIndex >= visibleKeys.length) {
    return null
  }
  return reorderUsageKeys(visibleKeys, key, visibleKeys[targetIndex]!, savedOrder)
}
