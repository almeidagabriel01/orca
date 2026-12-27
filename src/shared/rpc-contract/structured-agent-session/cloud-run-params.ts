import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

const Name = lazyZodSchema(() => z.string().trim().min(1).max(512))

/** Where the run would start: a workspace that exists, or a base branch for a new one. */
export const CloudStartCheckParams = lazyZodSchema(() =>
  z
    .object({
      repo: Name,
      worktree: Name.optional(),
      baseBranch: Name.optional(),
      /** `--account`; only the project's own passes where the project names one. */
      account: Name.optional(),
      /** The caller was told about `cloud_commits_not_pushed` and goes on. */
      acceptUnpushed: z.literal(true).optional()
    })
    .strict()
)

export const SetCloudCopyConsentParams = lazyZodSchema(() =>
  z
    .object({
      repo: Name,
      /** From the `cloud_copy_needs_owner` the person answers, so a changed account asks again. */
      accountKey: Name,
      value: z.enum(['allowed', 'denied'])
    })
    .strict()
)

export const BringBackParams = lazyZodSchema(() =>
  z.object({ sessionId: z.string().min(1), apply: Name.optional() }).strict()
)
