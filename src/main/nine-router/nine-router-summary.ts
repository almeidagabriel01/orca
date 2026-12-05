import type {
  NineRouterAccount,
  NineRouterAccountStatus,
  NineRouterAccountWindow
} from '../../shared/nine-router/nine-router-contract'

export type NineRouterSummary = {
  accounts: NineRouterAccount[]
  maxUtilization: number | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseStatus(value: unknown): NineRouterAccountStatus {
  return value === 'evitado' || value === 'limitado' ? value : 'ok'
}

function parseWindow(value: unknown): NineRouterAccountWindow | null {
  if (
    !isRecord(value) ||
    typeof value.usedPercent !== 'number' ||
    !Number.isFinite(value.usedPercent)
  ) {
    return null
  }
  return {
    usedPercent: Math.min(100, Math.max(0, value.usedPercent)),
    resetAt: typeof value.resetAt === 'string' ? value.resetAt : null
  }
}

function parseAccount(value: unknown): NineRouterAccount | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.provider !== 'string') {
    return null
  }
  return {
    id: value.id,
    provider: value.provider,
    label: typeof value.label === 'string' && value.label ? value.label : value.provider,
    window5h: parseWindow(value.window5h),
    window7d: parseWindow(value.window7d),
    activeAgents:
      typeof value.activeAgents === 'number' && value.activeAgents > 0
        ? Math.floor(value.activeAgents)
        : 0,
    status: parseStatus(value.status),
    ...(typeof value.maxUtilization === 'number' && Number.isFinite(value.maxUtilization)
      ? { maxUtilization: value.maxUtilization }
      : {})
  }
}

/** Maps GET /api/usage/summary; null when the body is not the documented shape. */
export function parseNineRouterSummary(body: unknown): NineRouterSummary | null {
  if (!isRecord(body) || !Array.isArray(body.accounts)) {
    return null
  }
  const accounts = body.accounts.flatMap((raw) => {
    const account = parseAccount(raw)
    return account ? [account] : []
  })
  const max = body.maxUtilization
  return {
    accounts,
    maxUtilization: typeof max === 'number' && Number.isFinite(max) ? max : null
  }
}

/** Null on any failure (no key, endpoint missing, auth refused, bad body) so callers fall back. */
export async function fetchNineRouterSummary(
  apiKey: string,
  baseUrl: string
): Promise<NineRouterSummary | null> {
  if (!apiKey) {
    return null
  }
  try {
    const res = await fetch(`${baseUrl}/api/usage/summary`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(5000)
    })
    return res.ok ? parseNineRouterSummary(await res.json()) : null
  } catch {
    return null
  }
}
