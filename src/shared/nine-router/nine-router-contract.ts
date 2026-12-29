/** 9router provider contract shared by launch (main), usage reader (main) and UI (renderer).
 *  The API key is never in code or settings: only the host reads NINE_ROUTER_KEY_FILE. */
export const NINE_ROUTER_ACCOUNT_CHOICE = '9router'
/** Brand name; never translated. */
export const NINE_ROUTER_LABEL = '9router'
export const NINE_ROUTER_CODEX_LABEL = '9router Codex'
export const NINE_ROUTER_BASE_URL = 'http://127.0.0.1:20128'
/** The agent ids that run Claude Code / Codex against the router; Orca's spawn adds endpoint and key. */
export const NINE_ROUTER_CLAUDE_AGENT = 'nine-router'
export const NINE_ROUTER_CODEX_AGENT = 'nine-router-codex'

/** The two agents that run a stock CLI against the host's router. */
export const isNineRouterAgent = (agent: string | undefined): boolean =>
  agent === NINE_ROUTER_CLAUDE_AGENT || agent === NINE_ROUTER_CODEX_AGENT
export const NINE_ROUTER_DEFAULT_CODEX_MODEL = 'cx/gpt-5.6-sol'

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

export type NineRouterAccountStatus = 'ok' | 'evitado' | 'limitado'

export type NineRouterAccountWindow = {
  /** 0-100, used (not remaining). */
  usedPercent: number
  /** ISO time the window resets, when known. */
  resetAt: string | null
}

/** One 9router connection, from GET /api/usage/summary. */
export type NineRouterAccount = {
  id: string
  provider: string
  label: string
  /** null when the provider exposes no such window. */
  window5h: NineRouterAccountWindow | null
  window7d: NineRouterAccountWindow | null
  activeAgents: number
  status: NineRouterAccountStatus
  /** This account's effective ceiling (percent), when the router reports one; else the global one. */
  maxUtilization?: number
}

export type NineRouterUsage = {
  reachable: boolean
  /** Per-day use from the database; the fallback when the summary endpoint is unavailable. */
  providers: NineRouterUsageProvider[]
  /** Per-account limits from the summary endpoint; empty when it is unavailable. */
  accounts: NineRouterAccount[]
  /** The routing ceiling (percent) above which an account is avoided. */
  maxUtilization: number | null
}

export const NINE_ROUTER_UNREACHABLE: NineRouterUsage = {
  reachable: false,
  providers: [],
  accounts: [],
  maxUtilization: null
}

/** GET /api/orca/status, the 9router's control surface; PATCHes answer the same shape. */
export type NineRouterStrategy = 'spread' | 'drain'

export type NineRouterRoutedAgent = {
  sessionId: string
  model: string
  effort: string | null
  /** ISO time the agent started using the account. */
  since: string
}

export type NineRouterStatusAccount = {
  id: string
  provider: 'claude' | 'codex' | 'antigravity' | 'github'
  name: string
  active: boolean
  /** 0-100, used; null when the provider exposes no such window. */
  usage5h: number | null
  usage7d: number | null
  /** ISO time each window resets, when the provider says. */
  resets5h: string | null
  resets7d: string | null
  agents: NineRouterRoutedAgent[]
}

export type NineRouterStatus = {
  version: 1
  autoModel: boolean
  strategy: NineRouterStrategy
  accounts: NineRouterStatusAccount[]
}

/** A change's answer: the new status, or why nothing changed. */
export type NineRouterChange =
  | { ok: true; status: NineRouterStatus }
  | { ok: false; error: 'last_active_account' | 'unavailable' }
