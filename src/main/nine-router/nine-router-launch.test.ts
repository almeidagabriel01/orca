import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ClaudeProfileRouter } from '../claude-accounts/profiles/routing/claude-profile-router'
import { applyClaudeEnvPatch } from '../claude-accounts/runtime-auth/environment'
import {
  assertNineRouterReachable,
  loadNineRouterKey,
  nineRouterClaudeEnv,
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
})
