// Shared hosts run a vps-heavy queue: the gate waits for a slot there instead of competing with queued jobs.
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'

const QUEUE_NAMES = new Set(['vps-heavy', 'heavy'])

// A nested queue job would wait for a slot its own parent holds.
function insideQueueJob() {
  let pid = process.ppid
  for (let depth = 0; depth < 64 && pid > 1; depth++) {
    const out =
      spawnSync('ps', ['-o', 'ppid=,args=', '-p', String(pid)], { encoding: 'utf8' }).stdout ?? ''
    const match = /^\s*(\d+)\s+(.*)$/.exec(out.trim())
    if (!match) {
      return false
    }
    if (
      match[2]
        .split(/\s+/)
        .slice(0, 3)
        .some((word) => QUEUE_NAMES.has(path.basename(word)))
    ) {
      return true
    }
    pid = Number(match[1])
  }
  return false
}

/** Exit code of the gate re-run through vps-heavy, or null to run it here (no queue, Windows, or already queued). */
export function runThroughHeavyQueue() {
  if (process.platform === 'win32' || process.env.ORCA_CHECK_NO_QUEUE === '1' || insideQueueJob()) {
    return null
  }
  const run = spawnSync('vps-heavy', [process.execPath, ...process.argv.slice(1)], {
    stdio: 'inherit',
    env: { ...process.env, ORCA_CHECK_NO_QUEUE: '1' }
  })
  if (run.error) {
    return null
  }
  return run.status ?? 1
}
