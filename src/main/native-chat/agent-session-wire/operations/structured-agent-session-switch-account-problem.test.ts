import { describe, expect, it, vi } from 'vitest'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { agentSwitchAccountProblem } from './structured-agent-session-switch-account-problem'

const record = (wslDistro: string | null = null) =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the check reads only location and spreads the rest into the home read.
  ({
    provider: 'claude',
    location: { wslDistro }
  }) as unknown as AgentSessionRecord

describe('agentSwitchAccountProblem', () => {
  it("checks a Codex account by reading its home on the chat's account", async () => {
    const home = vi.fn(async () => ({
      variable: 'CODEX_HOME',
      path: '/acct/side'
    }))
    await expect(agentSwitchAccountProblem(record(), 'codex', 'side', home)).resolves.toBeNull()
    expect(home).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'codex', accountChoice: 'side' }),
      'identity'
    )
  })

  it("says why the host can't run it", async () => {
    const gone = vi.fn(async () => {
      throw new Error("That Codex account isn't on this host anymore.")
    })
    await expect(agentSwitchAccountProblem(record(), 'codex', 'gone', gone)).resolves.toMatch(
      /isn't on this host/
    )
    await expect(
      agentSwitchAccountProblem(record('Ubuntu'), 'codex', 'side', gone)
    ).resolves.toMatch(/WSL/)
  })

  it('keeps Antigravity on the host account: its picks select the host login instead', async () => {
    await expect(
      agentSwitchAccountProblem(record(), 'antigravity', 'job', vi.fn())
    ).resolves.toMatch(/host's account/)
  })
})
