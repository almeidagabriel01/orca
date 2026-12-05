import { NINE_ROUTER_BASE_URL } from './nine-router-contract'

/** User-editable 9router display settings (Settings > Appearance > Status bar). Absent means default. */
export type NineRouterSettings = {
  /** Where the 9router answers, e.g. a tunnel on another port. */
  nineRouterBaseUrl?: string
  /** How often the status bar chip re-reads limits while the window is visible. */
  nineRouterUsageRefreshSeconds?: number
  /** Use the 9router's numbers on the Claude and Codex chips it serves; absent means on. */
  nineRouterUsageForAccounts?: boolean
  /** Explicit Orca account → 9router account choices, keyed by provider and saved Orca account id. */
  nineRouterAccountAliases?: Record<string, string>
}

export const DEFAULT_NINE_ROUTER_REFRESH_SECONDS = 60
export const MIN_NINE_ROUTER_REFRESH_SECONDS = 10
export const MAX_NINE_ROUTER_REFRESH_SECONDS = 3600

export function nineRouterAccountAliasKey(provider: 'claude' | 'codex', accountId: string): string {
  return `${provider}:${accountId}`
}

/** A valid http(s) URL without trailing slash, else the default. */
export function resolveNineRouterBaseUrl(value: unknown): string {
  if (typeof value !== 'string') {
    return NINE_ROUTER_BASE_URL
  }
  try {
    const url = new URL(value.trim())
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : NINE_ROUTER_BASE_URL
  } catch {
    return NINE_ROUTER_BASE_URL
  }
}

export function resolveNineRouterRefreshMs(value: unknown): number {
  const seconds =
    typeof value === 'number' && Number.isFinite(value)
      ? Math.min(
          MAX_NINE_ROUTER_REFRESH_SECONDS,
          Math.max(MIN_NINE_ROUTER_REFRESH_SECONDS, Math.round(value))
        )
      : DEFAULT_NINE_ROUTER_REFRESH_SECONDS
  return seconds * 1000
}
