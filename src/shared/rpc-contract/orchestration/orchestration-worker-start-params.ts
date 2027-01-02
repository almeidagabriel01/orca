import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { OptionalFiniteNumber, OptionalString, requiredString } from '../rpc-param-primitives'
import {
  CrossStoreParentRefSchema,
  WorkspaceBotOwnerSchema
} from '../workspaces/cross-store-parent-params'
import { AGENT_LAUNCH_SURFACES } from '../../agent-launch/contracts/agent-launch-surface'

export const OptionalWorkerLaunchPreference = lazyZodSchema(() =>
  z
    .string()
    .min(1)
    .max(512)
    .refine((value) => value === value.trim(), 'Surrounding whitespace is invalid')
    .optional()
)

/** A cloud worker is a new chat in the vendor's cloud, started from this computer. */
const NOT_WITH_CLOUD = ['on', 'terminal'] as const

export const WorkerStartParams = lazyZodSchema(() =>
  z
    .object({
      task: OptionalString,
      spec: OptionalString,
      taskTitle: OptionalString,
      /** Only from the paired Orca coordinating this Run: its Task's display name. */
      taskDisplayName: OptionalString,
      deps: OptionalString,
      parent: OptionalString,
      on: OptionalString,
      run: OptionalString,
      from: requiredString('Missing --from'),
      worktree: OptionalString,
      name: OptionalString,
      repo: OptionalString,
      baseBranch: OptionalString,
      displayName: OptionalString,
      comment: OptionalString,
      setup: z.enum(['run', 'skip', 'inherit']).optional(),
      terminal: OptionalString,
      agent: OptionalString,
      /** `--account`: system, 9router or a saved account id, over what the starter would hand on. */
      account: OptionalString,
      /** Runs the worker in the agent's own cloud; the value says why, for the person watching. */
      cloud: z.string().trim().min(1, 'Say why this runs in the cloud').max(300).optional(),
      /** With `--cloud`: the caller saw `cloud_commits_not_pushed` and starts anyway. */
      acceptUnpushed: z.literal(true).optional(),
      model: OptionalWorkerLaunchPreference,
      effort: OptionalWorkerLaunchPreference,
      /** `--surface`: chat or terminal for this start, over the host's default for new agent tabs. */
      surface: z.enum(AGENT_LAUNCH_SURFACES).optional(),
      retryOf: OptionalString,
      timeoutMs: OptionalFiniteNumber,
      devMode: z.boolean().optional(),
      /** What the creator started this worker for (`bot-item:<uid>`), checked by its owner before the
       *  start and kept on the Dispatch; opaque to orchestration. */
      origin: OptionalString,
      /** The question this worker is started to answer (`--for <message id>`), linked when the caller
       *  took it or reads the mailbox it sits in; otherwise the start goes ahead unlinked. */
      forQuestion: OptionalString,
      /** Only from the paired Orca coordinating this Run: its own ID for the Task this start creates or reopens. */
      adoptTaskId: OptionalString,
      /** Only from the paired Orca coordinating this Run: its own workspace, the parent of a new-child here. */
      crossStoreParent: CrossStoreParentRefSchema.optional(),
      /** Only from the paired Orca coordinating this Run: the bot owning this worker's workspace. */
      botOwner: WorkspaceBotOwnerSchema.optional(),
      /** Only from the paired Orca coordinating this Run: the start is in a chat lineage there, so it and
       *  the workers it starts start as chats here too. */
      chatLineage: z.literal(true).optional(),
      /** Only from the paired Orca coordinating this Run: the worker's bot doesn't work as anybody here. */
      withoutGitHub: z.literal(true).optional()
    })
    .superRefine((params, ctx) => {
      if (!params.task && !params.spec) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['task'],
          message: 'Missing --task or --spec'
        })
      }
      if (params.task && params.spec) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['spec'],
          message: '--task and --spec are mutually exclusive'
        })
      }
      // spec creates a new Task, so retryOf cannot refer to a prior Dispatch for it.
      if (params.retryOf && params.spec) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['retryOf'],
          message:
            '--retry-of needs --task <task_id> naming the failed Task; --spec creates a new one'
        })
      }
      if (params.cloud) {
        for (const key of NOT_WITH_CLOUD) {
          if (params[key] !== undefined) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: [key],
              message: `--cloud can't be combined with --${key}`
            })
          }
        }
        if (params.surface === 'terminal') {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['surface'],
            message: "--cloud can't be combined with --surface terminal: a cloud worker is a chat"
          })
        }
      } else if (params.acceptUnpushed) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['acceptUnpushed'],
          message: '--accept-unpushed needs --cloud'
        })
      }
    })
)
