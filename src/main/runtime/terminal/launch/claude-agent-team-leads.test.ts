import { describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from '../../orca-runtime'
import { ClaudeAgentTeamLeads } from './claude-agent-team-leads'
import type * as ShimEnv from './claude-agent-teams-shim-env'

vi.mock('./claude-agent-teams-shim-env', async (importOriginal) => ({
  ...(await importOriginal<typeof ShimEnv>()),
  ensureClaudeAgentTeamsShimDir: async () => '/shim',
  resolveClaudeAgentTeamsShimBin: () => '/bin/orca'
}))

describe('Claude Agent Teams leader auth', () => {
  it('tells the CLI to drop the inherited OAuth token for a saved account', async () => {
    const runtime = new OrcaRuntimeService(null, undefined, {
      prepareClaudeAuth: async () => ({
        configDir: '/homes/b',
        provenance: 'profile:b',
        envPatch: { CLAUDE_CONFIG_DIR: '/homes/b' }
      })
    })

    const launch = await runtime.parts.crew.claudeTeamLeads.prepareLeaderForHandle({
      handle: 'term-1',
      baseEnv: { CLAUDE_CODE_OAUTH_TOKEN: 'account-a', ANTHROPIC_AUTH_TOKEN: 'gateway' },
      prepareAuth: true
    })

    expect(launch.envToDelete).toEqual(['CLAUDE_CODE_OAUTH_TOKEN'])
    expect(launch.env).toMatchObject({ CLAUDE_CONFIG_DIR: '/homes/b' })
    expect(launch.env).not.toHaveProperty('CLAUDE_CODE_OAUTH_TOKEN')
  })

  it("starts on the account the pane's own claude command would use", async () => {
    const accountEnv = (paneEnv: Record<string, string>, account: string | null) => {
      const runtime = new OrcaRuntimeService(null, undefined, {
        prepareClaudeAuth: async () => ({
          configDir: account ?? '/home/me/.claude',
          provenance: account ? 'profile:b' : 'system',
          envPatch: account ? { CLAUDE_CONFIG_DIR: account } : {}
        })
      })
      return runtime.parts.crew.claudeTeamLeads
        .prepareLeaderForHandle({ handle: 'term-1', baseEnv: paneEnv, prepareAuth: true })
        .then(({ env, envToDelete }) => {
          const started: Record<string, string> = { ...paneEnv }
          envToDelete.forEach((key) => delete started[key])
          return { ...started, ...env }.CLAUDE_CONFIG_DIR
        })
    }
    const openedWithA = {
      CLAUDE_CONFIG_DIR: '/homes/a',
      ORCA_CLAUDE_INJECTED_CONFIG_DIR: '/homes/a'
    }
    const ownFolder = { ...openedWithA, ORCA_CLAUDE_USER_CONFIG_DIR: '/mine' }

    expect(await accountEnv(openedWithA, '/homes/b')).toBe('/homes/b')
    expect(await accountEnv(openedWithA, null)).toBeUndefined()
    expect(await accountEnv(ownFolder, null)).toBe('/mine')
    expect(await accountEnv({ ...ownFolder, CLAUDE_CONFIG_DIR: '/mine/' }, null)).toBe('/mine')
    expect(await accountEnv({ ...ownFolder, CLAUDE_CONFIG_DIR: '/mine/' }, '/homes/b')).toBe(
      '/homes/b'
    )
    expect(await accountEnv({ ...openedWithA, CLAUDE_CONFIG_DIR: '/pane' }, '/homes/b')).toBe(
      '/pane'
    )
  })

  // The wrong account here spends another plan's limit.
  it("asks for the project's account when the terminal runs on it", async () => {
    const runtime = new OrcaRuntimeService(null)
    const pty = { ptyId: 'pty-1', worktreeId: 'repo::/work' }
    const asked = vi.fn(async (_target?: unknown, choice?: string) => ({
      configDir: `/homes/${choice}`,
      provenance: `profile:${choice}`,
      envPatch: { CLAUDE_CONFIG_DIR: `/homes/${choice}` }
    }))
    const leads = new ClaudeAgentTeamLeads(
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the pane lookups below are read.
      {
        getLivePty: () => ({ pty }),
        getPty: () => pty,
        accountChoiceOf: () => 'project-b'
      } as never,
      runtime.parts.orchestration.claudeAgentTeams,
      asked
    )

    const launch = await leads.prepareLeaderForHandle({ handle: 'term-1', prepareAuth: true })

    expect(asked).toHaveBeenCalledWith(undefined, 'project-b')
    expect(launch.env).toMatchObject({ CLAUDE_CONFIG_DIR: '/homes/project-b' })
  })
})
