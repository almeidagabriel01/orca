import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  NINE_ROUTER_ACCOUNT_CHOICE,
  NINE_ROUTER_BASE_URL,
  NINE_ROUTER_KEY_FILE
} from '#shared/nine-router/nine-router-contract'
import {
  resolveNineRouterBaseUrl,
  type NineRouterSettings
} from '#shared/nine-router/nine-router-settings'

export const NINE_ROUTER_KEY_MISSING_MESSAGE = `9router API key not found. Create ~/${NINE_ROUTER_KEY_FILE} (chmod 600) on this machine.`
export const nineRouterUnreachableMessage = (baseUrl: string): string =>
  `9router is not responding at ${baseUrl}. Check the service or the tunnel to its port.`
export const NINE_ROUTER_UNREACHABLE_MESSAGE = nineRouterUnreachableMessage(NINE_ROUTER_BASE_URL)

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

export function nineRouterClaudeEnv(settings?: NineRouterSettings): {
  ANTHROPIC_BASE_URL: string
  ANTHROPIC_AUTH_TOKEN: string
} {
  if (!loadedKey) {
    throw new Error(NINE_ROUTER_KEY_MISSING_MESSAGE)
  }
  return {
    ANTHROPIC_BASE_URL: resolveNineRouterBaseUrl(settings?.nineRouterBaseUrl),
    ANTHROPIC_AUTH_TOKEN: loadedKey
  }
}

/** Any HTTP answer means the router is up; only a refused or timed-out connection fails. */
export async function assertNineRouterReachable(
  fetchImpl: (url: string, init: { signal: AbortSignal }) => Promise<unknown> = fetch,
  // Why this long: a busy host's router takes seconds; a paired client gives up on a create at 15 s.
  timeoutMs = 12_000,
  settings?: NineRouterSettings
): Promise<void> {
  const url = resolveNineRouterBaseUrl(settings?.nineRouterBaseUrl)
  try {
    // Why health: the root renders the dashboard, which a busy host answers far slower.
    await fetchImpl(`${url}/api/health`, {
      signal: AbortSignal.timeout(timeoutMs)
    })
  } catch {
    throw new Error(nineRouterUnreachableMessage(url))
  }
}

/** The env patch of a 9router launch; empty for any other choice (and for WSL, which has no key). */
export function envPatch(
  accountChoice: string | undefined,
  target?: { runtime?: string },
  settings?: NineRouterSettings
): Partial<ReturnType<typeof nineRouterClaudeEnv>> {
  return accountChoice === NINE_ROUTER_ACCOUNT_CHOICE && target?.runtime !== 'wsl'
    ? nineRouterClaudeEnv(settings)
    : {}
}

/** Before a launch: fail clearly when the key is missing or the router is down. */
export async function prepareNineRouterLaunch(
  accountChoice: string | undefined,
  settings?: NineRouterSettings
): Promise<void> {
  if (accountChoice === NINE_ROUTER_ACCOUNT_CHOICE) {
    await loadNineRouterKey()
    nineRouterClaudeEnv(settings)
    await assertNineRouterReachable(fetch, undefined, settings)
  }
}

const CODEX_TOKEN =
  /(^|[\s;&|('"`])((?:[^\s;&|('"`]*[\\/])?codex(?:\.cmd|\.exe)?)(?=$|[\s;&|)'"`])/i
const MODEL_FLAG = /(^|\s)(-m|--model)(\s|=)/
export const NINE_ROUTER_CODEX_KEY_ENV = 'NINE_ROUTER_API_KEY'
const quoted = (value: string): string => `'${value.replace(/'/g, `'\\''`)}'`

/** `codex ...` pointed at the router: provider flags only (the key rides in env, never argv).
 *  A model the user already put in the arguments wins over `defaultModel`. */
export function nineRouterCodexCommand(
  command: string,
  baseUrl: string,
  defaultModel: string
): string {
  const match = CODEX_TOKEN.exec(command)
  if (!match) {
    return command
  }
  const config = [
    'model_provider=nine',
    'model_providers.nine.name=9router',
    `model_providers.nine.base_url=${baseUrl}/v1`,
    `model_providers.nine.env_key=${NINE_ROUTER_CODEX_KEY_ENV}`,
    'model_providers.nine.wire_api=responses'
  ]
  const flags = [
    ...config.flatMap((entry) => ['-c', quoted(entry)]),
    ...(MODEL_FLAG.test(command) ? [] : ['-m', quoted(defaultModel)])
  ].join(' ')
  let end = match.index + match[0].length
  // A quoted executable path closes its quote before the arguments start.
  if (/['"]/.test(command[end] ?? '')) {
    end += 1
  }
  return `${command.slice(0, end)} ${flags}${command.slice(end)}`
}

/** Before a nine-router-codex spawn: the key into env, the provider into the command. */
export async function prepareNineRouterCodexLaunch(
  command: string,
  env: Record<string, string> | undefined,
  options: { settings?: NineRouterSettings; defaultModel: string; platform?: NodeJS.Platform }
): Promise<{ command: string; env: Record<string, string> }> {
  if ((options.platform ?? process.platform) === 'win32') {
    throw new Error('9router Codex launches are not supported on Windows yet.')
  }
  const baseUrl = resolveNineRouterBaseUrl(options.settings?.nineRouterBaseUrl)
  await loadNineRouterKey()
  if (!loadedKey) {
    throw new Error(NINE_ROUTER_KEY_MISSING_MESSAGE)
  }
  await assertNineRouterReachable(fetch, undefined, options.settings)
  return {
    command: nineRouterCodexCommand(command, baseUrl, options.defaultModel),
    env: { ...env, [NINE_ROUTER_CODEX_KEY_ENV]: loadedKey }
  }
}
