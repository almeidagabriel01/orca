import { describe, expect, it } from 'vitest'
import {
  parseHostMachineTotals,
  readRuntimeHostResources,
  toRuntimeHostResourceSamples,
  type RuntimeHostResourceResult
} from './runtime-host-resources'

describe('runtime-host-resources unattributedTerminalCount', () => {
  it('preserves positive unattributedTerminalCount and treats missing or 0 as absent', async () => {
    const withUnmeasured = await readRuntimeHostResources('env-a', async () => ({
      worktrees: [],
      unattributedTerminalCount: 2
    }))
    expect(withUnmeasured).toMatchObject({
      status: 'sampled',
      worktrees: [],
      unattributedTerminalCount: 2
    })

    const legacyServer = await readRuntimeHostResources('env-legacy', async () => ({
      worktrees: []
    }))
    expect(legacyServer).toMatchObject({
      status: 'sampled',
      worktrees: []
    })
    expect(legacyServer).not.toHaveProperty('unattributedTerminalCount')

    const zeroServer = await readRuntimeHostResources('env-zero', async () => ({
      worktrees: [],
      unattributedTerminalCount: 0
    }))
    expect(zeroServer).toMatchObject({
      status: 'sampled',
      worktrees: []
    })
    expect(zeroServer).not.toHaveProperty('unattributedTerminalCount')
  })

  it('carries unattributedTerminalCount into RuntimeHostResourceSample', () => {
    const forkFields = { app: null, machine: parseHostMachineTotals(null), chatsIncluded: false }
    const results: Record<string, RuntimeHostResourceResult> = {
      'env-a': { status: 'sampled', worktrees: [], ...forkFields, unattributedTerminalCount: 3 },
      'env-b': { status: 'sampled', worktrees: [], ...forkFields },
      'env-c': { status: 'unreachable' }
    }
    const labels: Record<string, string> = {
      'env-a': 'build-box',
      'env-b': 'staging-vm',
      'env-c': 'offline-box'
    }
    const hostLabel = (id: string) => labels[id] ?? id

    expect(toRuntimeHostResourceSamples(results, hostLabel)).toEqual([
      {
        hostId: 'runtime:env-a',
        hostLabel: 'build-box',
        worktrees: [],
        unattributedTerminalCount: 3
      },
      {
        hostId: 'runtime:env-b',
        hostLabel: 'staging-vm',
        worktrees: []
      }
    ])
  })
})
