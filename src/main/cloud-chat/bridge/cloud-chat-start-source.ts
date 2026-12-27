import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { mkdir, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { AgentSessionCloudRun } from '#shared/agent-launch/cloud/cloud-run-contract'
import { isFileMissing } from '#shared/errors/errno-code'
import { jsonField } from './cloud-cli-json'

/** How the code of one cloud session gets there. */
export type CloudStartSource = Pick<AgentSessionCloudRun, 'source' | 'commit'>

export function parseCloudStartSource(saved: unknown): CloudStartSource | null {
  const source = jsonField(saved, 'source')
  const commit = jsonField(saved, 'commit')
  return (source === 'github' || source === 'copy') && typeof commit === 'string'
    ? { source, commit }
    : null
}

/** What the host checked for one start. `copy` is the commit a copy would start from, only when the
 *  owner allowed one: Claude Code may need it although the code is on GitHub. */
export type CloudStartTicket = CloudStartSource & { copy?: string }

/** Where the host leaves what it checked for the next session of the chat `sessionId`. */
export function cloudStartSourcePath(directory: string, sessionId: string): string {
  return join(directory, `${encodeURIComponent(sessionId)}.start`)
}

export async function saveCloudStartSource(
  path: string,
  { source, commit, copy }: CloudStartTicket
): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  const next = `${path}.${process.pid}.tmp`
  await writeFile(next, JSON.stringify({ source, commit, copy }), { mode: 0o600 })
  await rename(next, path)
}

/** Each check allows one start, so it is gone once read. Null when the host checked nothing. */
export function takeCloudStartSource(path: string): CloudStartTicket | null {
  const taken = `${path}.${process.pid}.taken`
  try {
    renameSync(path, taken)
  } catch (error) {
    if (isFileMissing(error)) {
      return null
    }
    throw error
  }
  try {
    const saved: unknown = JSON.parse(readFileSync(taken, 'utf8'))
    const start = parseCloudStartSource(saved)
    const copy = jsonField(saved, 'copy')
    return start && { ...start, ...(typeof copy === 'string' ? { copy } : {}) }
  } finally {
    rmSync(taken, { force: true })
  }
}

/** How long Orca asks about a copy after Claude Code did. The account may get access meanwhile. */
const COPY_NEEDED_MS = 15 * 60_000

function copyNeededPath(directory: string, accountKey: string, folder: string): string {
  const name = createHash('sha256').update(`${accountKey}\0${folder}`).digest('hex')
  return join(directory, `${name}.copy-needed`)
}

/** Claude Code couldn't get `folder` from GitHub on this login. Only it can tell, so the host's next
 *  check asks the owner about a copy. */
export function noteCopyNeeded(directory: string, accountKey: string, folder: string): void {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  writeFileSync(copyNeededPath(directory, accountKey, folder), '', { mode: 0o600 })
}

export async function copyWasNeeded(
  directory: string,
  accountKey: string,
  folder: string
): Promise<boolean> {
  const noted = await stat(copyNeededPath(directory, accountKey, folder)).catch(() => null)
  return noted !== null && Date.now() - noted.mtimeMs < COPY_NEEDED_MS
}
