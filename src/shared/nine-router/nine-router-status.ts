import type {
  NineRouterRoutedAgent,
  NineRouterStatus,
  NineRouterStatusAccount
} from './nine-router-contract'

const PROVIDERS = ['claude', 'codex', 'antigravity', 'github'] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null)

const percent = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : null

function parseAgent(value: unknown): NineRouterRoutedAgent | null {
  if (!isRecord(value)) {
    return null
  }
  const sessionId = text(value.sessionId)
  const model = text(value.model)
  const since = text(value.since)
  return sessionId && model && since
    ? { sessionId, model, effort: text(value.effort), since }
    : null
}

function parseAccount(value: unknown): NineRouterStatusAccount | null {
  if (!isRecord(value)) {
    return null
  }
  const id = text(value.id)
  const provider = PROVIDERS.find((candidate) => candidate === value.provider)
  if (!id || !provider || typeof value.active !== 'boolean') {
    return null
  }
  return {
    id,
    provider,
    name: text(value.name) ?? provider,
    active: value.active,
    usage5h: percent(value.usage5h),
    usage7d: percent(value.usage7d),
    resets5h: text(value.resets5h),
    resets7d: text(value.resets7d),
    agents: (Array.isArray(value.agents) ? value.agents : []).flatMap(
      (agent) => parseAgent(agent) ?? []
    )
  }
}

/** Maps GET /api/orca/status field by field, so nothing undocumented reaches a client; null when the
 *  body is another version or shape. */
export function parseNineRouterStatus(body: unknown): NineRouterStatus | null {
  if (
    !isRecord(body) ||
    body.version !== 1 ||
    typeof body.autoModel !== 'boolean' ||
    (body.strategy !== 'spread' && body.strategy !== 'drain') ||
    !Array.isArray(body.accounts)
  ) {
    return null
  }
  return {
    version: 1,
    autoModel: body.autoModel,
    strategy: body.strategy,
    accounts: body.accounts.flatMap((account) => parseAccount(account) ?? [])
  }
}
