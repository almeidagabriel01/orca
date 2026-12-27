// What the session's report command printed. Only a command's output counts: the session's own words
// are retyped by its model, and can be wrong.

import { createHash } from 'node:crypto'
import {
  CLOUD_BRANCH_REPORT_COMMAND,
  CLOUD_PATCH_LABEL,
  CLOUD_PATCH_MAX_BYTES,
  type CloudBringBackResult,
  type CloudRunSource
} from '#shared/agent-launch/cloud/cloud-run-contract'
import { jsonField, parseCliJson } from '../bridge/cloud-cli-json'
import type { ClaudeCloudEventsAnswer, ClaudeCloudEventsQuery } from '../claude/claude-cloud-events'
import type { ClaudeCloudRow } from '../claude/claude-cloud-transcript'

export type CloudEventsReader = (query: ClaudeCloudEventsQuery) => Promise<ClaudeCloudEventsAnswer>

export type CloudResultRefused = Extract<CloudBringBackResult, { kind: 'refused' }>

export const refused = (
  reason: CloudResultRefused['reason'],
  facts: Omit<CloudResultRefused, 'kind' | 'reason'> = {}
): CloudResultRefused => ({ kind: 'refused', reason, ...facts })

/** A command's output of 25,000 characters was measured to arrive whole with pages this small. */
const PAGE_EVENTS = 8
/** The tool cuts long events to fit a page, so a report cut in a full one may be whole in a small one. */
const SMALL_PAGE_EVENTS = 2
// ponytail: a report further back than this reads as none. A session runs it as it stops.
const MAX_PAGES = 8

type Output = Extract<ClaudeCloudRow, { kind: 'output' }>

/** `commit` is where the run started: a copy's report is the diff from it. */
function reports(source: CloudRunSource, commit: string, row: ClaudeCloudRow): boolean {
  if (row.kind !== 'call' || row.tool !== 'Bash') {
    return false
  }
  const command = jsonField(parseCliJson(row.text), 'command')
  if (typeof command !== 'string') {
    return false
  }
  return source === 'github'
    ? command.includes(CLOUD_BRANCH_REPORT_COMMAND)
    : command.includes(`git diff --binary --full-index ${commit} HEAD`) &&
        command.includes(CLOUD_PATCH_LABEL)
}

const isIdle = (rows: ClaudeCloudRow[]): boolean => {
  // The cloud closes a turn with this call; it may come after the turn's own end.
  const newest = rows.findLast(
    (row) => row.kind !== 'other' && !(row.kind === 'call' && row.tool === 'WrapUp')
  )
  return !newest || newest.kind === 'ended' || newest.kind === 'stopped'
}

/** The newest report's output, read back from the end of a session that stopped working. */
export async function readCloudReport(
  read: CloudEventsReader,
  sessionId: string,
  run: { source: CloudRunSource; commit: string }
): Promise<Output | CloudResultRefused> {
  let rows: ClaudeCloudRow[] = []
  let before: string | undefined
  let limit = PAGE_EVENTS
  for (let pages = 0; pages < MAX_PAGES * (PAGE_EVENTS / limit); pages += 1) {
    const answer = await read({
      session_id: sessionId,
      limit,
      ...(before ? { before_id: before } : {})
    })
    if (answer.kind !== 'page') {
      return refused('unreadable')
    }
    rows = [...answer.page.rows, ...rows]
    if (pages === 0 && !isIdle(rows)) {
      return refused('still_working')
    }
    const at = rows.findLastIndex((row) => reports(run.source, run.commit, row))
    if (at !== -1) {
      const next = rows[at + 1]
      if (next?.kind === 'output' && next.cut && limit === PAGE_EVENTS) {
        limit = SMALL_PAGE_EVENTS
        rows = []
        before = undefined
        pages = -1
        continue
      }
      return next?.kind === 'output' ? next : refused('unreadable')
    }
    if (!answer.page.more || !answer.page.ids) {
      break
    }
    before = answer.page.ids.first
  }
  // Not "no changes": that would tell the person they may drop the session's work.
  return refused('unreadable')
}

/** The branch and commit on two lines of their own; git still has to accept both. */
export function reportedBranch({ text }: Output): { name: string; commit: string } | null {
  const lines = text.split('\n').map((line) => line.trim())
  const at = lines.findIndex((line) => /^[0-9a-f]{40}$/.test(line))
  const name = lines[at - 1]
  return name && !/\s/.test(name) ? { name, commit: lines[at]! } : null
}

/** The patch under the report's first line, only when its size and hash say it is whole. */
export function reportedPatch({
  text,
  cut
}: Output): { patch: string; sha256: string } | CloudResultRefused {
  const header = new RegExp(`^${CLOUD_PATCH_LABEL} +(\\d+) +([0-9a-f]{64})\\b.*\\n?`, 'm').exec(
    text
  )
  if (!header) {
    return refused('unreadable')
  }
  const size = Number(header[1])
  const sha256 = header[2]!
  if (size === 0) {
    return refused('no_changes')
  }
  if (size > CLOUD_PATCH_MAX_BYTES) {
    return refused('too_large', { size })
  }
  const body = text.slice(header.index + header[0].length)
  // A reader may drop the output's final line break, so one try adds it back.
  for (const candidate of cut ? [] : [body, `${body}\n`]) {
    const bytes = Buffer.from(candidate).subarray(0, size)
    if (bytes.length === size && createHash('sha256').update(bytes).digest('hex') === sha256) {
      return { patch: bytes.toString(), sha256 }
    }
  }
  return refused('unreadable')
}
