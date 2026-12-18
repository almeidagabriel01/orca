import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

const jobIdSchema = () => z.string().min(1).max(64)

export const QueueSubmitParams = lazyZodSchema(() =>
  z.object({
    command: z.string().min(1).max(32_768),
    cwd: z.string().min(1).max(4096),
    priority: z.number().int().min(-1000).max(1000).optional(),
    host: z.enum(['auto', 'vps', 'mac']).optional()
  })
)
// Método próprio: um servidor sem ele recusa. Num campo de `queue.submit`, o servidor antigo
// descartaria a chave e rodaria o comando, que o chamador também roda.
export const QueueLeaseParams = lazyZodSchema(() =>
  z.object({
    command: z.string().min(1).max(32_768),
    cwd: z.string().min(1).max(4096),
    priority: z.number().int().min(-1000).max(1000).optional(),
    lease: z.object({
      ownerPid: z.number().int().min(2),
      group: z.string().max(128).optional(),
      immediate: z.boolean().optional(),
      /** O chamador sabe rodar este comando no Mac; sem isso a vaga é sempre da VPS. */
      macCapable: z.boolean().optional(),
      estimate: z
        .object({
          durationMs: z.number().int().min(0),
          memoryBytes: z.number().int().min(0),
          cpu: z.number().min(0),
          samples: z.number().int().min(0),
          macSetupMs: z.number().int().min(0).optional()
        })
        .optional(),
      /** Pedido de novo (nova tentativa do Mac): mantém o lugar de quando o job entrou. */
      queuedAtMs: z.number().int().min(0).optional(),
      maxJobs: z.number().int().min(1).max(999).optional(),
      maxJobsFile: z.string().max(4096).optional()
    })
  })
)
export const QueueListParams = lazyZodSchema(() => z.object({}))
export const QueuePlanParams = lazyZodSchema(() => z.object({}))
export const QueueGetOffloadParams = lazyZodSchema(() => z.object({}))
export const QueueSetOffloadParams = lazyZodSchema(() => z.object({ enabled: z.boolean() }))
export const QueueGetParamsParams = lazyZodSchema(() => z.object({}))
// Caminhos e tipos são conferidos no host contra a tabela de parâmetros; `null` apaga a chave.
export const QueueSetParamsParams = lazyZodSchema(() =>
  z.object({
    patch: z.record(
      z.string().min(1).max(64),
      z.union([
        z.number(),
        z.boolean(),
        z.string().max(8192),
        z.null(),
        z
          .array(
            z.union([
              z.string().max(1024),
              z.number(),
              z.tuple([z.string().max(1024), z.number(), z.number()])
            ])
          )
          .max(200)
      ])
    )
  })
)
export const QueueListRulesParams = lazyZodSchema(() => z.object({}))
export const QueueDeleteRuleParams = lazyZodSchema(() =>
  z.object({ id: z.string().min(1).max(128) })
)
export const QueueListPinnedParams = lazyZodSchema(() => z.object({}))
export const QueueReleasePinnedParams = lazyZodSchema(() =>
  z.object({ signature: z.string().min(1).max(32_768) })
)
export const QueueJobParams = lazyZodSchema(() => z.object({ jobId: jobIdSchema() }))
export const QueueWaitParams = lazyZodSchema(() =>
  z.object({ jobId: jobIdSchema(), timeoutMs: z.number().int().min(0).max(600_000).optional() })
)
export const QueueMoveParams = lazyZodSchema(() =>
  z.object({
    jobId: jobIdSchema(),
    /** A number is the absolute 0-based place in the waiting order. */
    to: z.union([z.enum(['up', 'down', 'top', 'bottom']), z.number().int().min(0).max(10_000)])
  })
)
export const QueueReleaseParams = lazyZodSchema(() =>
  z.object({
    jobId: jobIdSchema(),
    exitCode: z.number().int().min(0).max(255).optional(),
    peakMemoryBytes: z.number().int().min(0).optional(),
    meanCpu: z.number().min(0).optional()
  })
)
