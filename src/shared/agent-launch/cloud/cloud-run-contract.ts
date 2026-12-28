// The names every part of a cloud run shares: how it starts, what it reports, what comes back.

import { isCloudChatAgent } from './cloud-chat-agent'

/** The only mode in which a cloud session never waits for an answer it can't get from outside. */
export const CLOUD_CHAT_PERMISSION_MODE = 'dontAsk'

/** A session names its outcome on a `RESULT:` line, anywhere in its text; the last one wins. */
export const CLOUD_RESULT_LABEL = 'RESULT:'
export const CLOUD_RESULT_OUTCOMES = ['done', 'failed', 'question'] as const
export type CloudResultOutcome = (typeof CLOUD_RESULT_OUTCOMES)[number]
/** A session told to name an outcome at every stop names one before its background task has ended. */
export const CLOUD_BACKGROUND_RULE = `If you stop only to wait for something you run in the background, the work isn't over: leave out the ${CLOUD_RESULT_LABEL} line, and only say what you wait for. Once it has ended and you have finished, send one new message with the line and everything you have to report under it.`
/** The answers it offers with `RESULT: question`, as `OPTIONS: a | b`. */
export const CLOUD_OPTIONS_LABEL = 'OPTIONS:'
/** A bot item asks with these answers, so it shares their limits. */
export const CLOUD_OPTION_LIMITS = { options: 8, label: 150 } as const
/** A session that pushed runs this last: Orca reads the branch and commit from its output. */
export const CLOUD_BRANCH_REPORT_COMMAND = 'git branch --show-current; git rev-parse HEAD'

/** Starts the line above a copied session's patch: its size in bytes and its SHA-256. */
export const CLOUD_PATCH_LABEL = 'ORCA_PATCH'
/** Ends it, so no tool or reader trims the patch's last lines. */
export const CLOUD_PATCH_END_LINE = 'ORCA_END'
/** 25,000 characters of output were measured to arrive whole; the other lines need the rest. */
export const CLOUD_PATCH_MAX_BYTES = 24_000

/** A session that got a copy commits everything, then runs this alone and last: Orca reads the
 *  result from its output. `commit` is `cloudRun.commit`. */
export function cloudPatchReportCommand(commit: string): string {
  if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(commit)) {
    throw new Error('Not a commit id.')
  }
  const file = '/tmp/orca.patch'
  return `git diff --binary --full-index ${commit} HEAD > ${file} && { echo "${CLOUD_PATCH_LABEL} $(wc -c < ${file}) $(sha256sum < ${file})"; head -c ${CLOUD_PATCH_MAX_BYTES} ${file}; echo ${CLOUD_PATCH_END_LINE}; }`
}

/** Ends the prompt of a turn that only reads a session again after a restart. Matched with `endsWith`,
 *  since Orca may put context ahead of it. It must never be sent, nor start a session. */
export const CLOUD_FOLLOW_MESSAGE =
  'Orca restarted. It is reading this cloud session again and sent it nothing.'

/** What the last read of the session said. */
export type CloudReadState = 'working' | 'waiting' | 'done' | 'failed' | 'unreadable'

const CLOUD_ACCOUNT_SOURCES = ['project', 'active', 'chosen'] as const

/** The account a run is bound to, as people see it. */
export type CloudRunAccount = {
  /** May be an email: never in a log, and never sent to a guest. */
  label: string
  /** The label is no part of the email: the person's own name for it, or one of Orca's. */
  named?: true
  /** The project's default, the account active on the computer when the run started, or, in a
   *  project without a default, another one picked for the task. */
  source: (typeof CLOUD_ACCOUNT_SOURCES)[number]
}

/** How the session got the code. The result comes back the same way: a branch or a patch. */
export type CloudRunSource = 'github' | 'copy'

/** Saved with a cloud chat when it starts, and never chosen again. */
export type AgentSessionCloudRun = {
  account: CloudRunAccount
  /** `cloudAccountKey` of the login it started on: another login must not read or answer it. */
  accountKey: string
  source: CloudRunSource
  /** The commit it started from. */
  commit: string
}

/** The cloud part of a chat's summary; a chat that moved back to this computer has none. */
export function cloudStatusOf(record: { provider: string; cloudRun?: AgentSessionCloudRun }): {
  cloud?: AgentSessionCloudStatus
} {
  return record.cloudRun && isCloudChatAgent(record.provider)
    ? { cloud: { account: record.cloudRun.account } }
    : {}
}

export function isAgentSessionCloudRun(value: unknown): value is AgentSessionCloudRun {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const { account, accountKey, source, commit } = value as Record<string, unknown>
  const { label, source: from } = (account ?? {}) as Record<string, unknown>
  return (
    typeof label === 'string' &&
    CLOUD_ACCOUNT_SOURCES.some((known) => known === from) &&
    typeof accountKey === 'string' &&
    accountKey !== '' &&
    (source === 'github' || source === 'copy') &&
    typeof commit === 'string'
  )
}

/** A cloud chat's part of its status summary; never its login. */
export type AgentSessionCloudStatus = {
  account?: CloudRunAccount
  readState?: CloudReadState
  /** When the session last said something, once it has been quiet for long. A notice, not a state. */
  quietSince?: number
  /** The session's page. */
  url?: string
  /** The last read that worked; only with `unreadable`. */
  readAt?: number
  /** The vendor answered that this session doesn't exist; only with `unreadable`. */
  sessionMissing?: true
  /** The run's login is the reason; only with `unreadable`. */
  accountProblem?: 'cloud_account_not_connected' | 'cloud_account_changed'
}

/** Shown to a teammate on a shared agent, whose message would start a session. */
export const CLOUD_START_NEEDS_OWNER =
  'Only the owner of the account can start a cloud session. Ask them to send the first message'

export const CLOUD_START_ERROR_CODES = [
  'cloud_account_not_connected',
  'cloud_account_changed',
  'cloud_account_mismatch',
  'cloud_origin_mismatch',
  'cloud_commits_not_pushed',
  'cloud_copy_needs_owner'
] as const

/** Why a run can't start, or go on, with what the notice needs to say it. A start that throws uses
 *  `code` as its error code and carries this as `data.problem`. */
export type CloudStartProblem =
  /** Signed out, removed, or a route with no cloud of its own. */
  | { code: 'cloud_account_not_connected'; account: string; named?: true }
  /** The same folder holds another login now. */
  | { code: 'cloud_account_changed'; account: string; named?: true }
  | { code: 'cloud_account_mismatch'; account: string; named?: true; requested: string }
  /** The base branch lives on another remote than `origin`, the only one the cloud uses. */
  | { code: 'cloud_origin_mismatch'; remote: string }
  /** `commits` are not on `origin`; the cloud would start from `startCommit`. */
  | {
      code: 'cloud_commits_not_pushed'
      commits: number
      uncommittedChanges: boolean
      startCommit: string
    }
  /** The code would be sent as a copy and nobody allowed it for this project and account. */
  | { code: 'cloud_copy_needs_owner'; account: string; accountKey: string }

/** Asked before anything is created, by people and bots alike. */
export type CloudStartCheck =
  | { ok: true; account: CloudRunAccount; source: CloudRunSource; commit: string }
  /** `account`: the one the run would use, when only its code stops it. */
  | { ok: false; problem: CloudStartProblem; account?: CloudRunAccount }

/** The owner's answer about sending a copy, by `cloudAccountKey`; an account not here was not asked. */
export type CloudCopyConsent = Record<string, 'allowed' | 'denied'>

export function normalizeCloudCopyConsent(value: unknown): CloudCopyConsent | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined
  }
  const entries = Object.entries(value).filter(
    ([, answer]) => answer === 'allowed' || answer === 'denied'
  )
  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

export type CloudBringBackRefusal =
  | 'not_a_cloud_chat'
  | 'still_working'
  | 'no_changes'
  | 'unreadable'
  | 'account_changed'
  /** Larger than what was measured to arrive whole. */
  | 'too_large'
  /** It adds a link or a submodule, or names a path in `.git` or outside the workspace. */
  | 'unsafe'
  | 'does_not_apply'
  /** The workspace has commits or changes of its own; a branch is fetched but not merged. */
  | 'workspace_changed'
  /** The result is no longer the one the person looked at. */
  | 'result_changed'

/** `base` is the workspace's commit the result was checked against. `preview` is a commit on no
 *  branch, holding the whole result with `base` as its parent, for a diff viewer. */
type CloudChanges = {
  files: number
  added: number
  removed: number
  applied: boolean
  base: string
  preview: string
}

/** `agentSession.bringBack`. It only shows the result, unless `apply` names the one shown: the
 *  branch's `commit` or the patch's `sha256`. */
export type CloudBringBackResult =
  | ({ kind: 'patch'; sha256: string } & CloudChanges)
  | ({ kind: 'branch'; name: string; commit: string } & CloudChanges)
  | {
      kind: 'refused'
      reason: CloudBringBackRefusal
      /** Where the branch was fetched to. */
      branch?: string
      /** The patch's bytes, when `too_large`. */
      size?: number
      /** The files that are in the way. */
      paths?: string[]
    }

/** Whether a session has a result to bring: it exists, Orca can read it, and it isn't at work or
 *  waiting for an answer. */
export function cloudResultCanCome(summary: {
  status: string | null
  cloud?: AgentSessionCloudStatus
}): boolean {
  const { status, cloud } = summary
  return (
    status === 'idle' &&
    cloud?.url !== undefined &&
    (cloud.readState === undefined || cloud.readState === 'done' || cloud.readState === 'failed')
  )
}
