import { runProcess } from '@orca/process-host'
import { jsonField, jsonList, parseCliJson } from '../bridge/cloud-cli-json'
import { CLOUD_READ_ANSWER, CLOUD_READ_COMMAND, claudeCloudReadMod } from './claude-cloud-read-mod'
import { readClaudeCloudPage, type ClaudeCloudPage } from './claude-cloud-transcript'

const READ_TIMEOUT_MS = 60_000
const MAX_WHY_CHARS = 300
const NO_SESSION = /session not found|requested resource was not found/i

export type ClaudeCloudProgram = {
  command: string
  prefixArgs: readonly string[]
  env: NodeJS.ProcessEnv
}

export type ClaudeCloudEventsQuery = {
  session_id: string
  limit: number
  after_id?: string
  before_id?: string
}

export type ClaudeCloudEventsAnswer =
  | { kind: 'page'; page: ClaudeCloudPage }
  /** `missing`: the vendor answered that there is no such session. */
  | { kind: 'refused'; why: string; missing?: true }

function refused(why: string): ClaudeCloudEventsAnswer {
  const short = why.trim().slice(0, MAX_WHY_CHARS)
  return { kind: 'refused', why: short, ...(NO_SESSION.test(short) ? { missing: true } : {}) }
}

/** The mod's answer from what `claude -p` printed: a result object, or a list that holds one. */
export function readClaudeCloudAnswer(stdout: string): ClaudeCloudEventsAnswer {
  const printed = parseCliJson(stdout)
  const result = Array.isArray(printed)
    ? printed.find((entry) => jsonField(entry, 'type') === 'result')
    : printed
  const said = jsonField(result, 'result')
  const at = typeof said === 'string' ? said.indexOf(CLOUD_READ_ANSWER) : -1
  if (typeof said !== 'string' || at === -1) {
    return refused(
      typeof said === 'string' && said ? said : 'Claude Code didn’t run Orca’s read command.'
    )
  }
  const answer = parseCliJson(said.slice(at + CLOUD_READ_ANSWER.length))
  const text = jsonList(answer, 'content')
    .map((part) => jsonField(part, 'text'))
    .join('')
  // Only a true one: a page the reader can't parse is refused below anyway.
  if (jsonField(answer, 'isError') === true) {
    return refused(text || 'Claude Code couldn’t read the session.')
  }
  const page = readClaudeCloudPage(text)
  return page
    ? { kind: 'page', page }
    : refused('Claude Code showed the session in a form this version of Orca can’t read.')
}

/** Reads one page through Claude Code, with the task's account. `cwd` must be a folder Orca owns. */
export async function readClaudeCloudEvents(
  program: ClaudeCloudProgram & { cwd: string },
  query: ClaudeCloudEventsQuery,
  signal: AbortSignal
): Promise<ClaudeCloudEventsAnswer> {
  try {
    const result = await runProcess({
      program: program.command,
      args: [
        ...program.prefixArgs,
        '-p',
        `/${CLOUD_READ_COMMAND} ${JSON.stringify(query)}`,
        '--plugin-dir',
        await claudeCloudReadMod(program.cwd),
        // No settings of the person's: their hooks must not run on every read.
        '--setting-sources',
        '',
        '--no-session-persistence',
        '--no-chrome',
        '--output-format',
        'json'
      ],
      cwd: program.cwd,
      env: program.env,
      timeoutMs: READ_TIMEOUT_MS,
      signal
    })
    if (result.timedOut) {
      return refused('Claude Code took too long to read the session.')
    }
    const answer = readClaudeCloudAnswer(result.stdout)
    return answer.kind === 'refused' && result.code !== 0 && result.stderr
      ? refused(result.stderr)
      : answer
  } catch (error) {
    return refused(error instanceof Error ? error.message : String(error))
  }
}
