/** 9router provider contract shared by launch (main), usage reader (main) and UI (renderer).
 *  The API key is never in code or settings: only the host reads NINE_ROUTER_KEY_FILE. */
export const NINE_ROUTER_ACCOUNT_CHOICE = '9router'
/** Brand name; never translated. */
export const NINE_ROUTER_LABEL = '9router'
export const NINE_ROUTER_BASE_URL = 'http://127.0.0.1:20128'
/** Relative to the host's home directory; chmod 600, read only on the host. */
export const NINE_ROUTER_KEY_FILE = '.9router/api-key'

export type NineRouterUsageProvider = {
  provider: string
  name: string
  used: number
  /** null when the provider reports no limit. */
  limit: number | null
  /** ISO time the window resets, when known. */
  resetsAt: string | null
}

export type NineRouterUsage = {
  reachable: boolean
  providers: NineRouterUsageProvider[]
}
