import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

const host = () => z.enum(['vps', 'mac'])
const bytes = () => z.number().min(0)

export const JobSchedulerPlanParams = lazyZodSchema(() =>
  z.object({
    jobs: z
      .array(
        z.object({
          jobId: z.string().min(1).max(64),
          command: z.string().min(1).max(32_768),
          cwd: z.string().max(4096),
          status: z.enum(['running', 'waiting']),
          queuedAtMs: z.number(),
          startedAtMs: z.number().nullable(),
          priority: z.number(),
          exclusiveGroup: z.string().max(200).nullable(),
          host: host(),
          memoryBytes: bytes().nullable()
        })
      )
      .max(500),
    capacities: z
      .array(
        z.object({
          host: host(),
          reachable: z.boolean(),
          slots: z.number().int().min(0),
          freeMemoryBytes: bytes(),
          cpuLoad: z.number().min(0).max(1)
        })
      )
      .max(2)
  })
)
export const JobSchedulerRecordRunParams = lazyZodSchema(() =>
  z.object({
    command: z.string().min(1).max(32_768),
    cwd: z.string().max(4096),
    host: host(),
    ok: z.boolean(),
    failureCause: z
      .enum([
        'host-env',
        'missing-tool',
        'local-service',
        'missing-path',
        'timeout',
        'code-error',
        'out-of-memory'
      ])
      .optional(),
    exitCode: z.number().int().optional(),
    durationMs: z.number().min(0),
    peakMemoryBytes: bytes(),
    cpu: z.number().min(0)
  })
)
export const JobSchedulerFeedbackParams = lazyZodSchema(() =>
  z.object({
    command: z.string().min(1).max(32_768),
    cwd: z.string().max(4096),
    action: z.enum(['top', 'up', 'down', 'bottom', 'run-now'])
  })
)
