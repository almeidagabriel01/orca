export type StatusBarUsageOrder = string[]

export const DEFAULT_STATUS_BAR_USAGE_ORDER: StatusBarUsageOrder = []

const MAX_USAGE_ORDER_ITEMS = 200

export function normalizeStatusBarUsageOrder(value: unknown): StatusBarUsageOrder {
  if (!Array.isArray(value)) {
    return []
  }
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') {
      continue
    }
    const trimmed = item.trim()
    if (!trimmed || seen.has(trimmed)) {
      continue
    }
    seen.add(trimmed)
    result.push(trimmed)
    if (result.length >= MAX_USAGE_ORDER_ITEMS) {
      break
    }
  }
  return result
}
