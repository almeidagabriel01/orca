import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  NINE_ROUTER_BASE_URL,
  type NineRouterUsage,
  type NineRouterUsageProvider
} from '../../shared/nine-router/nine-router-contract'

const DB_FILE = '.9router/db/data.sqlite'
const UNREACHABLE: NineRouterUsage = { reachable: false, providers: [] }

async function routerIsUp(): Promise<boolean> {
  try {
    // Why: /api/health is public in 9router, so no API key is needed (or read) here.
    const res = await fetch(`${NINE_ROUTER_BASE_URL}/api/health`, {
      signal: AbortSignal.timeout(2000)
    })
    return res.status < 500
  } catch {
    return false
  }
}

type DailyProvider = { promptTokens?: number; completionTokens?: number }

/**
 * Today's usage per provider from the 9router database. /api/usage/* needs a dashboard
 * login (the API key is refused), so this reads a temp copy read-only. Only the provider,
 * active flag and rate-limit time are selected: tokens and keys are never read.
 * ponytail: no per-provider quota (9router only exposes it behind its dashboard login).
 */
export async function readNineRouterUsage(
  home: string = homedir(),
  now: Date = new Date()
): Promise<NineRouterUsage> {
  if (!(await routerIsUp())) {
    return UNREACHABLE
  }
  const source = join(home, DB_FILE)
  if (!existsSync(source)) {
    return { reachable: true, providers: [] }
  }
  const dir = mkdtempSync(join(tmpdir(), 'nine-router-'))
  try {
    const copy = join(dir, 'data.sqlite')
    copyFileSync(source, copy)
    if (existsSync(`${source}-wal`)) {
      copyFileSync(`${source}-wal`, `${copy}-wal`)
    }
    const db = new DatabaseSync(copy, { readOnly: true })
    try {
      const rows = db
        .prepare(
          `SELECT provider, json_extract(data, '$.rateLimitedUntil') AS until
           FROM providerConnections WHERE isActive = 1`
        )
        .all() as { provider: string; until: string | null }[]
      const dateKey = now.toISOString().slice(0, 10)
      const day = db.prepare('SELECT data FROM usageDaily WHERE dateKey = ?').get(dateKey) as
        | { data: string }
        | undefined
      const byProvider = (day ? JSON.parse(day.data).byProvider : {}) as Record<
        string,
        DailyProvider
      >
      const providers = new Map<string, NineRouterUsageProvider>()
      for (const { provider, until } of rows) {
        const used = byProvider?.[provider]
        const resets = until && new Date(until) > now ? until : null
        const prev = providers.get(provider)
        providers.set(provider, {
          provider,
          name: provider,
          used: (used?.promptTokens ?? 0) + (used?.completionTokens ?? 0),
          limit: null,
          // A provider is limited only when all its connections are; keep the soonest reset.
          resetsAt: prev
            ? resets && prev.resetsAt
              ? resets < prev.resetsAt
                ? resets
                : prev.resetsAt
              : null
            : resets
        })
      }
      return { reachable: true, providers: [...providers.values()] }
    } finally {
      db.close()
    }
  } catch {
    return { reachable: true, providers: [] }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
