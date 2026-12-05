import { existsSync } from 'node:fs'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { NineRouterUsageProvider } from '../../../shared/nine-router/nine-router-contract'
import SyncDatabase from '../../sqlite/sync-database'

const OPEN_TIMEOUT_MS = 250

const rowsSchema = lazyZodSchema(() =>
  z.array(z.object({ provider: z.string(), until: z.string().nullable() }))
)
const daySchema = lazyZodSchema(() =>
  z.object({
    byProvider: z
      .record(
        z.string(),
        z.object({
          promptTokens: z.number().optional(),
          completionTokens: z.number().optional()
        })
      )
      .optional()
  })
)

/**
 * Today's usage per provider from the 9router database. Only the provider, active flag and
 * rate-limit time are selected: tokens and keys are never read. Open only in a worker.
 * ponytail: no per-provider quota (9router only exposes it behind its dashboard login).
 */
export function readNineRouterUsageProviders(dbPath: string, now: Date): NineRouterUsageProvider[] {
  if (!existsSync(dbPath)) {
    return []
  }
  const db = new SyncDatabase(dbPath, {
    readonly: true,
    fileMustExist: true,
    timeout: OPEN_TIMEOUT_MS
  })
  try {
    const rows = rowsSchema.parse(
      db
        .prepare(
          `SELECT provider, json_extract(data, '$.rateLimitedUntil') AS until
           FROM providerConnections WHERE isActive = 1`
        )
        .all()
    )
    const day = z
      .object({ data: z.string() })
      .optional()
      .parse(
        db
          .prepare('SELECT data FROM usageDaily WHERE dateKey = ?')
          .get(now.toISOString().slice(0, 10))
      )
    const byProvider = day ? daySchema.parse(JSON.parse(day.data)).byProvider : undefined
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
    return [...providers.values()]
  } finally {
    db.close()
  }
}
