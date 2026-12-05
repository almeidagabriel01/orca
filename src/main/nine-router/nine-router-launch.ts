import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  NINE_ROUTER_ACCOUNT_CHOICE,
  NINE_ROUTER_BASE_URL,
  NINE_ROUTER_KEY_FILE
} from '../../shared/nine-router/nine-router-contract'

export const NINE_ROUTER_KEY_MISSING_MESSAGE = `9router API key not found. Create ~/${NINE_ROUTER_KEY_FILE} (chmod 600) on this machine.`
export const NINE_ROUTER_UNREACHABLE_MESSAGE = `9router is not responding at ${NINE_ROUTER_BASE_URL}. Check the service or the tunnel on port 20128.`

// Why: the launch env is built synchronously, so the key is read asynchronously first
// (per launch and once at startup) and held only in this module's memory.
let loadedKey = ''

/** Main process only: read the key file; '' when absent. Never logged or put in settings. */
export async function readNineRouterKeyFile(home: string = homedir()): Promise<string> {
  try {
    return (await readFile(join(home, NINE_ROUTER_KEY_FILE), 'utf8')).trim()
  } catch {
    // The OS error never names the key; the one clear error is thrown at use.
    return ''
  }
}

export async function loadNineRouterKey(home: string = homedir()): Promise<void> {
  loadedKey = await readNineRouterKeyFile(home)
}

export function nineRouterClaudeEnv(): {
  ANTHROPIC_BASE_URL: string
  ANTHROPIC_AUTH_TOKEN: string
} {
  if (!loadedKey) {
    throw new Error(NINE_ROUTER_KEY_MISSING_MESSAGE)
  }
  return {
    ANTHROPIC_BASE_URL: NINE_ROUTER_BASE_URL,
    ANTHROPIC_AUTH_TOKEN: loadedKey
  }
}

/** Any HTTP answer means the router is up; only a refused or timed-out connection fails. */
export async function assertNineRouterReachable(
  fetchImpl: (url: string, init: { signal: AbortSignal }) => Promise<unknown> = fetch,
  timeoutMs = 3000
): Promise<void> {
  try {
    await fetchImpl(NINE_ROUTER_BASE_URL, {
      signal: AbortSignal.timeout(timeoutMs)
    })
  } catch {
    throw new Error(NINE_ROUTER_UNREACHABLE_MESSAGE)
  }
}

/** The env patch of a 9router launch; empty for any other choice (and for WSL, which has no key). */
export function envPatch(
  accountChoice: string | undefined,
  target?: { runtime?: string }
): Partial<ReturnType<typeof nineRouterClaudeEnv>> {
  return accountChoice === NINE_ROUTER_ACCOUNT_CHOICE && target?.runtime !== 'wsl'
    ? nineRouterClaudeEnv()
    : {}
}

/** Before a launch: fail clearly when the key is missing or the router is down. */
export async function prepareNineRouterLaunch(accountChoice: string | undefined): Promise<void> {
  if (accountChoice === NINE_ROUTER_ACCOUNT_CHOICE) {
    await loadNineRouterKey()
    nineRouterClaudeEnv()
    await assertNineRouterReachable()
  }
}
