import {
  CURSOR_MODELS_BUCKET_NAME,
  CURSOR_OTHER_MODELS_BUCKET_NAME
} from '../rate-limits/cursor-usage-buckets'
import type {
  PrepaidAccountBalance,
  ProviderRateLimits,
  RateLimitBucket,
  RateLimitWindow
} from '../rate-limits/rate-limit-types'

export const WEEKLY_WINDOW_MINUTES = 10_080

// Structural so mobile's decoded snapshot, whose provider id is any string, fits too.
type ProviderUsageWindows = {
  provider: string
  session: RateLimitWindow | null
  weekly: RateLimitWindow | null
  fableWeekly?: RateLimitWindow | null
  monthly?: RateLimitWindow | null
  buckets?: readonly (RateLimitWindow & { name: string })[]
  prepaidBalance?: PrepaidAccountBalance | null
}

export type UsageWindowSection =
  | { kind: 'bucket'; name: string; window: RateLimitBucket }
  | {
      kind: 'session' | 'weekly' | 'fableWeekly' | 'monthly' | 'plan' | 'mcp'
      window: RateLimitWindow | null
    }

// `satisfies` makes a provider added to ProviderRateLimits fail the typecheck until it has a name.
const PROVIDER_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  claude: 'Claude',
  codex: 'Codex',
  gemini: 'Gemini',
  'opencode-go': 'OpenCode Go',
  kimi: 'Kimi',
  minimax: 'MiniMax',
  grok: 'Grok',
  antigravity: 'Antigravity',
  zcode: 'ZCode',
  cursor: 'Cursor',
  copilot: 'Copilot',
  muse: 'Muse',
  deepseek: 'DeepSeek'
} satisfies Record<ProviderRateLimits['provider'], string>

// A provider id from a newer host falls back to the id itself.
export function getProviderDisplayName(provider: string): string {
  return Object.hasOwn(PROVIDER_DISPLAY_NAMES, provider)
    ? PROVIDER_DISPLAY_NAMES[provider]
    : provider
}

export function hasUsageData(provider: ProviderUsageWindows): boolean {
  return Boolean(
    provider.session ||
    provider.weekly ||
    provider.fableWeekly ||
    provider.monthly ||
    (provider.buckets && provider.buckets.length > 0) ||
    provider.prepaidBalance
  )
}

function sortGroupedBuckets<T extends RateLimitWindow & { name: string; group?: string }>(
  buckets: readonly T[]
): T[] {
  if (!buckets.some((bucket) => Boolean(bucket.group))) {
    return [...buckets]
  }
  const grouped = new Map<string, T[]>()
  const ungrouped: T[] = []
  for (const bucket of buckets) {
    if (bucket.group) {
      const list = grouped.get(bucket.group) ?? []
      list.push(bucket)
      grouped.set(bucket.group, list)
    } else {
      ungrouped.push(bucket)
    }
  }
  const sorted: T[] = []
  for (const list of grouped.values()) {
    sorted.push(
      ...[...list].sort((a, b) => {
        if (a.windowMinutes === b.windowMinutes) {
          return 0
        }
        if (a.windowMinutes === 0) {
          return 1
        }
        if (b.windowMinutes === 0) {
          return -1
        }
        return a.windowMinutes - b.windowMinutes
      })
    )
  }
  sorted.push(...ungrouped)
  return sorted
}

/** The usage windows a provider shows, in order; session and weekly stay as null placeholders. */
export function getUsageWindowSections(p: ProviderUsageWindows): UsageWindowSection[] {
  if (p.buckets?.length) {
    const orderedBuckets = sortGroupedBuckets(p.buckets)
    // Drop the rollup only when it repeats a listed weekly pool.
    const { weekly } = p
    const weeklyDuplicatesBucket =
      weekly !== null &&
      orderedBuckets.some(
        (bucket) =>
          bucket.windowMinutes === WEEKLY_WINDOW_MINUTES &&
          bucket.usedPercent === weekly.usedPercent &&
          bucket.resetsAt === weekly.resetsAt
      )
    // Omit Cursor's duplicate monthly plan total only when model pool rows are already shown (#49904).
    const cursorShowsModelPools =
      p.provider === 'cursor' &&
      p.buckets.some(
        (bucket) =>
          bucket.name === CURSOR_MODELS_BUCKET_NAME ||
          bucket.name === CURSOR_OTHER_MODELS_BUCKET_NAME
      )
    return [
      ...orderedBuckets.map((bucket) => ({
        kind: 'bucket' as const,
        name: bucket.name,
        window: bucket
      })),
      ...(p.monthly && !cursorShowsModelPools
        ? [
            {
              kind: p.provider === 'cursor' ? ('plan' as const) : ('monthly' as const),
              window: p.monthly
            }
          ]
        : []),
      ...(weeklyDuplicatesBucket || p.provider === 'copilot'
        ? []
        : [{ kind: 'weekly' as const, window: p.weekly }])
    ]
  }
  const sections: UsageWindowSection[] = [
    { kind: 'session', window: p.session },
    { kind: 'weekly', window: p.weekly }
  ]
  if (p.fableWeekly) {
    sections.push({ kind: 'fableWeekly', window: p.fableWeekly })
  }
  if (p.monthly) {
    sections.push({ kind: p.provider === 'zcode' ? 'mcp' : 'monthly', window: p.monthly })
  }
  return sections
}
