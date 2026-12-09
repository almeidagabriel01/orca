import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { requiredString } from './rpc-param-primitives'

export const DiagnosticsHeavyQueueCountsParams = lazyZodSchema(() => z.object({}))

export const DiagnosticsProcessTreeParams = lazyZodSchema(() =>
  z.object({
    sessionId: requiredString('Missing session id')
  })
)

const HeavyQueuePid = lazyZodSchema(() => z.number().int().positive())
const HeavyQueueProject = lazyZodSchema(() =>
  z
    .string()
    .min(1)
    .max(80)
    .refine((name) => !name.startsWith('-') && !name.includes('\0'))
)

/** One control of a host's vps-heavy queue; the host's own script validates the job. */
export const DiagnosticsHeavyQueueActionParams = lazyZodSchema(() =>
  z.discriminatedUnion('action', [
    z.object({
      action: z.literal('move'),
      pid: HeavyQueuePid,
      to: z.enum(['up', 'down', 'top', 'bottom'])
    }),
    // Absolute 1-based place in the order, in one call so a job queued meanwhile cannot shift it.
    z.object({
      action: z.literal('move-to'),
      pid: HeavyQueuePid,
      position: z.number().int().min(1).max(10_000)
    }),
    z.object({
      action: z.literal('priority-set'),
      project: HeavyQueueProject,
      pauseOthers: z.boolean().optional()
    }),
    z.object({ action: z.literal('priority-clear'), project: HeavyQueueProject }),
    z.object({ action: z.literal('run-now'), pid: HeavyQueuePid, extra: z.boolean() }),
    z.object({ action: z.literal('cancel'), pid: HeavyQueuePid }),
    z.object({ action: z.literal('stop'), pid: HeavyQueuePid }),
    z.object({ action: z.literal('pause'), pid: HeavyQueuePid }),
    z.object({ action: z.literal('resume'), pid: HeavyQueuePid }),
    z.object({ action: z.literal('slots'), slots: z.number().int().min(1).max(9) }),
    z.object({
      action: z.literal('move-host'),
      pid: HeavyQueuePid,
      // The host checks it against its own peers file.
      peer: z.string().min(1).max(256),
      cwd: z
        .string()
        .max(4096)
        .refine((cwd) => cwd.startsWith('/') && !cwd.includes('\0'), 'cwd must be absolute')
    })
  ])
)
export type HeavyQueueAction = z.infer<typeof DiagnosticsHeavyQueueActionParams>

export const DiagnosticsHeavyJobMoveSourceParams = lazyZodSchema(() =>
  z.object({ pid: HeavyQueuePid })
)

const BoundedArg = lazyZodSchema(() =>
  z
    .string()
    .max(8192)
    .refine((arg) => !arg.includes('\0'))
)

/** What another host asks of this one before moving a job here; nothing in it is trusted. */
export const DiagnosticsHeavyJobTargetParams = lazyZodSchema(() =>
  z.object({
    remoteUrl: z.string().min(1).max(1024),
    // git check-ref-format runs on it too; this only rejects option-like and oversized names.
    branch: z
      .string()
      .min(1)
      .max(255)
      .refine((branch) => !branch.startsWith('-') && !branch.includes('@{')),
    commit: z.string().regex(/^[0-9a-f]{40}$/),
    relativeDir: z
      .string()
      .max(4096)
      .refine(
        (dir) =>
          !dir.startsWith('/') &&
          !dir.includes('\\') &&
          !dir.includes('\0') &&
          dir.split('/').every((part) => part !== '..'),
        'relativeDir must stay inside the checkout'
      ),
    argv: z.array(BoundedArg).min(1).max(256),
    prepare: z.boolean()
  })
)

/** Clients that show chats ask for them; older hosts ignore it and send terminals only. */
export const DiagnosticsMemoryParams = lazyZodSchema(() =>
  z.object({ withChats: z.boolean().optional() })
)
