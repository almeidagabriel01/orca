import { expect, it, vi } from 'vitest'
import { startTerminalTabProviderRetirement } from './terminal-tab-close-providers'

const host = vi.hoisted(() => ({ running: new Set<string>() }))

// Answers as a server's split tab does: a pane that became the last one mid-close is refused.
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({
  callRuntimeRpc: async (_target: unknown, _method: string, params: { terminal: string }) => {
    const wasLast = host.running.size === 1
    await Promise.resolve()
    if (!wasLast && host.running.size === 1) {
      throw new Error('last_pane')
    }
    host.running.delete(params.terminal)
  }
}))

it('leaves no terminal of a closed split tab running on its server', async () => {
  host.running = new Set(['term_a', 'term_b'])
  startTerminalTabProviderRetirement({
    localPtyTeardownOwnedExternally: false,
    remoteCloseOwnedByHost: false,
    state: {} as never,
    tabId: 'tab-1',
    retirementPlan: {
      tabId: 'tab-1',
      worktreeId: null,
      ptyIds: [],
      localOrSshPtyIds: [],
      runtimeTerminals: ['term_a', 'term_b'].map((handle) => ({
        ptyId: `remote:env-1@@${handle}`,
        environmentId: 'env-1',
        handle
      })),
      cleanupOnlyPtyIds: [],
      sharedPtyIds: [],
      unroutablePtyIds: []
    }
  })
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect([...host.running]).toEqual([])
})
