import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { NineRouterUsageProvider } from '../../shared/nine-router/nine-router-contract'

const resultSchema = lazyZodSchema(() =>
  z.array(
    z.object({
      provider: z.string(),
      name: z.string(),
      used: z.number(),
      limit: z.number().nullable(),
      resetsAt: z.string().nullable()
    })
  )
)

// Validate structured-clone replies at the worker boundary.
export function parseNineRouterUsageProviders(value: unknown): NineRouterUsageProvider[] | null {
  const parsed = resultSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}
