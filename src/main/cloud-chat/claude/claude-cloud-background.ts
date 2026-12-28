import type { ClaudeCloudRow } from './claude-cloud-transcript'

/** How Claude Code answers a call whose work goes on after the turn: a command, an agent, a monitor. */
const STARTED =
  /^(?:Command .*\bbackground(?:ed)?\b.*\bwith ID: |Async agent launched|Monitor started)/
/** The same for a task Claude asked about, which then wakes nobody. */
const ENDED = /^<retrieval_status>[^]*<status>(?:completed|failed|killed)<\/status>/
const STOP_TOOLS = new Set(['TaskStop', 'KillShell', 'KillBash'])

/** How a row changes the number of background tasks that may still wake the session. */
export function backgroundTaskChange(row: ClaudeCloudRow): -1 | 0 | 1 {
  if (row.kind === 'call') {
    return STOP_TOOLS.has(row.tool) ? -1 : 0
  }
  if (row.kind !== 'output') {
    return 0
  }
  return STARTED.test(row.text) ? 1 : ENDED.test(row.text) ? -1 : 0
}
