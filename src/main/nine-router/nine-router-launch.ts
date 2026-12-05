import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  NINE_ROUTER_ACCOUNT_CHOICE,
  NINE_ROUTER_BASE_URL,
  NINE_ROUTER_KEY_FILE
} from '../../shared/nine-router/nine-router-contract'

export const NINE_ROUTER_KEY_MISSING_MESSAGE = `9router API key not found. Create ~/${NINE_ROUTER_KEY_FILE} (chmod 600) on this machine.`
export const NINE_ROUTER_UNREACHABLE_MESSAGE = `9router is not responding at ${NINE_ROUTER_BASE_URL}. Check the service or the tunnel on port 20128.`

/** Main process only: the key is read per launch, never cached, logged or put in settings. */
export function nineRouterClaudeEnv(home: string = homedir()): {
  ANTHROPIC_BASE_URL: string
  ANTHROPIC_AUTH_TOKEN: string
} {
  let key = ''
  try {
    key = readFileSync(join(home, NINE_ROUTER_KEY_FILE), 'utf8').trim()
  } catch {
    // Fall through to the one clear error; the OS error never names the key.
  }
  if (!key) {
    throw new Error(NINE_ROUTER_KEY_MISSING_MESSAGE)
  }
  return { ANTHROPIC_BASE_URL: NINE_ROUTER_BASE_URL, ANTHROPIC_AUTH_TOKEN: key }
}

/** Any HTTP answer means the router is up; only a refused or timed-out connection fails. */
export async function assertNineRouterReachable(
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 3000
): Promise<void> {
  try {
    await fetchImpl(NINE_ROUTER_BASE_URL, { signal: AbortSignal.timeout(timeoutMs) })
  } catch {
    throw new Error(NINE_ROUTER_UNREACHABLE_MESSAGE)
  }
}

/** The env patch of a 9router launch; empty for any other choice (and for WSL, which has no key). */
export function envPatch(
  accountChoice: string | undefined,
  target?: { runtime: string }
): Partial<ReturnType<typeof nineRouterClaudeEnv>> {
  return accountChoice === NINE_ROUTER_ACCOUNT_CHOICE && target?.runtime !== 'wsl'
    ? nineRouterClaudeEnv()
    : {}
}

/** Before a launch: fail clearly when the key is missing or the router is down. */
export async function prepareNineRouterLaunch(accountChoice: string | undefined): Promise<void> {
  if (accountChoice === NINE_ROUTER_ACCOUNT_CHOICE) {
    nineRouterClaudeEnv()
    await assertNineRouterReachable()
  }
}
