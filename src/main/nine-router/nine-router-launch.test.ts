import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ClaudeProfileRouter } from '../claude-accounts/profiles/routing/claude-profile-router'
import { applyClaudeEnvPatch } from '../claude-accounts/runtime-auth/environment'
import {
  assertNineRouterReachable,
  loadNineRouterKey,
  nineRouterClaudeEnv,
  nineRouterCodexCommand,
  prepareNineRouterCodexLaunch,
  NINE_ROUTER_KEY_MISSING_MESSAGE,
  NINE_ROUTER_UNREACHABLE_MESSAGE
} from './nine-router-launch'

const FAKE_KEY = 'fake-key-for-tests'
const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

function home(withKey: boolean): string {
  const root = mkdtempSync(join(tmpdir(), 'orca-9router-'))
  roots.push(root)
  if (withKey) {
    mkdirSync(join(root, '.9router'))
    writeFileSync(join(root, '.9router', 'api-key'), `${FAKE_KEY}\n`)
  }
  return root
}

function router(userHome: string): ClaudeProfileRouter {
  return new ClaudeProfileRouter({
    getSettings: () => ({
      claudeManagedAccounts: [],
      activeClaudeManagedAccountId: null,
      activeClaudeManagedAccountIdsByRuntime: undefined,
      agentStatusHooksEnabled: false,
      disabledTuiAgents: []
    }),
    dataRoot: join(userHome, 'data'),
    userHome,
    env: {}
  })
}

describe('9router launch', () => {
  it('reads the key from the host file and fails clearly without it', async () => {
    await loadNineRouterKey(home(true))
    expect(nineRouterClaudeEnv().ANTHROPIC_AUTH_TOKEN).toBe(FAKE_KEY)
    await loadNineRouterKey(home(false))
    expect(() => nineRouterClaudeEnv()).toThrow(NINE_ROUTER_KEY_MISSING_MESSAGE)
  })

  it('reports an unreachable router without the key', async () => {
    const down = () => Promise.reject(new Error('ECONNREFUSED'))
    await expect(assertNineRouterReachable(down)).rejects.toThrow(NINE_ROUTER_UNREACHABLE_MESSAGE)
    await expect(
      assertNineRouterReachable(() => Promise.resolve(new Response('', { status: 401 })))
    ).resolves.toBeUndefined()
  })

  it('only the 9router choice injects the endpoint, with no account folder', async () => {
    const userHome = home(true)
    await loadNineRouterKey(userHome)
    const r = router(userHome)
    const patch = r.launchEnv('9router')
    expect(patch.ANTHROPIC_BASE_URL).toBeTruthy()
    expect(patch.CLAUDE_CONFIG_DIR).toBeUndefined()
    const env = applyClaudeEnvPatch({ ANTHROPIC_API_KEY: 'x' }, patch)
    expect(env.ANTHROPIC_AUTH_TOKEN).toBeDefined()
    expect(env.ANTHROPIC_API_KEY).toBeUndefined()
    expect(r.launchEnv('system').ANTHROPIC_BASE_URL).toBeUndefined()
    expect(r.launchEnv().ANTHROPIC_AUTH_TOKEN).toBeUndefined()
  })

  it('uses the configured address for the Claude launch', async () => {
    const userHome = home(true)
    await loadNineRouterKey(userHome)
    const custom = new ClaudeProfileRouter({
      getSettings: () => ({
        claudeManagedAccounts: [],
        activeClaudeManagedAccountId: null,
        activeClaudeManagedAccountIdsByRuntime: undefined,
        agentStatusHooksEnabled: false,
        disabledTuiAgents: [],
        nineRouterBaseUrl: 'http://10.0.0.5:9000/'
      }),
      dataRoot: join(userHome, 'data'),
      userHome,
      env: {}
    })
    expect(custom.launchEnv('9router').ANTHROPIC_BASE_URL).toBe('http://10.0.0.5:9000')
  })
})

describe('9router Codex launch', () => {
  const BASE = 'http://127.0.0.1:20128'

  it('points the codex token at the router and never puts the key in the command', () => {
    const command = nineRouterCodexCommand('codex --sandbox read-only', BASE, 'cx/gpt-6-luna')
    expect(command).toContain("-c 'model_provider=nine'")
    expect(command).toContain(`-c 'model_providers.nine.base_url=${BASE}/v1'`)
    expect(command).toContain("-c 'model_providers.nine.env_key=NINE_ROUTER_API_KEY'")
    expect(command).toContain("-c 'model_providers.nine.wire_api=responses'")
    expect(command).toContain("-m 'cx/gpt-6-luna'")
    expect(command.endsWith(' --sandbox read-only')).toBe(true)
    expect(command).not.toContain(FAKE_KEY)
  })

  it('keeps a model the arguments already name, and a resolved executable path', () => {
    const command = nineRouterCodexCommand("'/opt/bin/codex' -m 'cx/gpt-6-sol' hi", BASE, 'x/y')
    expect(command.match(/ -m /g)).toHaveLength(1)
    expect(command).toContain("'/opt/bin/codex' -c")
    expect(nineRouterCodexCommand('cd codex-app && codex', BASE, 'x/y')).toMatch(
      /^cd codex-app && codex -c /
    )
    expect(nineRouterCodexCommand('echo nothing', BASE, 'x/y')).toBe('echo nothing')
  })

  it('puts the key in env only, and fails clearly without it', async () => {
    const userHome = home(true)
    const up = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 200 }))
    const prevHome = process.env.HOME
    process.env.HOME = userHome
    try {
      const out = await prepareNineRouterCodexLaunch(
        'codex',
        { A: '1' },
        {
          defaultModel: 'm',
          platform: 'linux'
        }
      )
      expect(out.env).toEqual({ A: '1', NINE_ROUTER_API_KEY: FAKE_KEY })
      expect(out.command).not.toContain(FAKE_KEY)
      process.env.HOME = home(false)
      await expect(
        prepareNineRouterCodexLaunch('codex', {}, { defaultModel: 'm', platform: 'linux' })
      ).rejects.toThrow(NINE_ROUTER_KEY_MISSING_MESSAGE)
      await expect(
        prepareNineRouterCodexLaunch('codex', {}, { defaultModel: 'm', platform: 'win32' })
      ).rejects.toThrow(/Windows/)
    } finally {
      process.env.HOME = prevHome
      up.mockRestore()
    }
  })
})
