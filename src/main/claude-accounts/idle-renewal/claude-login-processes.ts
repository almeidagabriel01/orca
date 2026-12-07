import { readdir, readFile, readlink, realpath } from 'node:fs/promises'
import { join } from 'node:path'

// Why argv and exe, not the process name: the native binary reports its version as its name,
// and every shell under a session inherits CLAUDE_CONFIG_DIR.
const CLAUDE_PROGRAM = /(^|\/)claude$|\/claude\/versions\/[^/]+$/
const CLAUDE_SCRIPT = /@anthropic-ai\/claude-(code|agent-sdk)/

async function canonical(path: string): Promise<string> {
  return realpath(path).catch(() => path)
}

async function isClaudeProcess(dir: string): Promise<boolean> {
  const argv = (await readFile(join(dir, 'cmdline'), 'utf8')).split('\0')
  const exe = await readlink(join(dir, 'exe')).catch(() => '')
  return (
    CLAUDE_PROGRAM.test(exe) ||
    CLAUDE_PROGRAM.test(argv[0] ?? '') ||
    argv.some((arg) => CLAUDE_SCRIPT.test(arg))
  )
}

/**
 * Whether a running Claude uses this login (Linux). `systemDefault` also counts a Claude started
 * without CLAUDE_CONFIG_DIR. An unreadable process table counts as in use.
 */
export async function isClaudeLoginInUse(
  home: string,
  systemDefault: boolean,
  procRoot = '/proc'
): Promise<boolean> {
  let entries: string[]
  try {
    entries = await readdir(procRoot)
  } catch {
    return true
  }
  const wanted = await canonical(home)
  for (const pid of entries.filter((entry) => /^\d+$/.test(entry))) {
    const dir = join(procRoot, pid)
    try {
      if (!(await isClaudeProcess(dir))) {
        continue
      }
      const configDir = (await readFile(join(dir, 'environ'), 'utf8'))
        .split('\0')
        .find((entry) => entry.startsWith('CLAUDE_CONFIG_DIR='))
        ?.slice('CLAUDE_CONFIG_DIR='.length)
      if (configDir ? (await canonical(configDir)) === wanted : systemDefault) {
        return true
      }
    } catch {
      // The process exited, or belongs to another user who cannot touch this login.
    }
  }
  return false
}
