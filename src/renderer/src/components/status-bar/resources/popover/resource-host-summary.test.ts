import { describe, expect, it } from 'vitest'
import { parseHostMachineTotals } from '../../host-connections/runtime-host-resources'
import { buildResourceHostSummary } from './resource-host-summary'

const session = (sessionId: string, paneKey: string | null) => ({
  sessionId,
  paneKey,
  pid: 1,
  cpu: 1,
  memory: 10
})

const worktree = (sessions: ReturnType<typeof session>[]) => ({
  worktreeId: 'repo::/w',
  worktreeName: 'w',
  repoId: 'repo',
  repoName: 'repo',
  cpu: 1,
  memory: 10,
  sessions,
  history: []
})

const panes = {
  has: (paneKey: string) => paneKey === 'tab:agent',
  isRunningCommand: (paneKey: string) => paneKey === 'tab:command'
}

describe('buildResourceHostSummary', () => {
  it('reports the shown machine on its own numbers and counts agents and commands', () => {
    const host = buildResourceHostSummary({
      id: 'local',
      label: 'This computer',
      isLocal: true,
      snapshot: {
        app: { cpu: 12, memory: 500 },
        host: { totalMemory: 16, usedMemory: 8, cpuCoreCount: 8, cpuUsagePercent: 25 },
        worktrees: [
          worktree([
            session('daemon-agent', null),
            session('hook-agent', 'tab:agent'),
            session('cmd', 'tab:command'),
            session('shell', 'tab:shell')
          ])
        ]
      },
      daemonSessions: [{ id: 'daemon-agent', paneKey: undefined, agentOwnership: 'present' }],
      panes
    })
    expect(host.machine?.cpuPercent).toBe(25)
    expect(host.machine?.memory).toEqual({ used: 8, total: 16 })
    expect(host.orca).toEqual({ cpu: 12, memory: 500 })
    expect(host.counts).toEqual({ terminals: 4, agents: 2, commands: 1 })
  })
})

describe('parseHostMachineTotals', () => {
  it('reads every whole-machine total a current server sends', () => {
    expect(
      parseHostMachineTotals({
        totalMemory: 16,
        usedMemory: 12,
        cpuCoreCount: 8,
        loadAverage1m: 2,
        cpuUsagePercent: 37.5,
        swapTotal: 0,
        swapUsed: 0,
        diskTotal: 500,
        diskUsed: 200,
        loadAverage: [2, 1.5, 1],
        outsideOrca: [
          { name: 'harvey-harvey-1', kind: 'container', cpu: 4, memory: 90, processCount: 5 },
          { name: 'x', kind: 'daemon', cpu: 1, memory: 1, processCount: 1 },
          { name: 'y', kind: 'command', cpu: -1, memory: 1, processCount: 1 }
        ],
        heavyQueue: {
          readAt: 9_000,
          slots: 2,
          controls: true,
          jobs: [
            {
              pid: 7,
              status: 'running',
              slot: 1,
              position: 3,
              queuedAt: 1_000,
              startedAt: 2_000,
              cwd: '/w/app',
              command: 'x'.repeat(9_000),
              workspace: { worktreeId: 'app::/w/app', worktreeName: 'app', repoName: 'App' }
            },
            {
              pid: 8,
              status: 'waiting',
              slot: 0,
              position: 1,
              direct: true,
              queuedAt: 3_000,
              cwd: '/tmp',
              command: 'make',
              workspace: { worktreeId: 1 }
            },
            { pid: -1, status: 'waiting', queuedAt: 1, cwd: '/', command: 'bad' },
            { pid: 9, status: 'paused', queuedAt: 1, cwd: '/', command: 'bad' }
          ]
        }
      })
    ).toEqual({
      cpuPercent: 37.5,
      cpuCores: 8,
      memory: { used: 12, total: 16 },
      swap: { used: 0, total: 0 },
      disk: { used: 200, total: 500 },
      loadAverage: [2, 1.5, 1],
      outsideOrca: [
        { name: 'harvey-harvey-1', kind: 'container', cpu: 4, memory: 90, processCount: 5 }
      ],
      outsideQueue: null,
      heavyQueue: {
        readAt: 9_000,
        slots: 2,
        controls: true,
        canStop: false,
        jobs: [
          {
            pid: 7,
            status: 'running',
            slot: 1,
            position: null,
            ordered: false,
            direct: false,
            extra: false,
            queuedAt: 1_000,
            startedAt: 2_000,
            cwd: '/w/app',
            command: 'x'.repeat(8_192),
            workspace: { worktreeId: 'app::/w/app', worktreeName: 'app', repoName: 'App' }
          },
          {
            pid: 8,
            status: 'waiting',
            slot: null,
            position: 1,
            ordered: false,
            direct: true,
            extra: false,
            queuedAt: 3_000,
            startedAt: null,
            cwd: '/tmp',
            command: 'make'
          }
        ]
      }
    })
  })

  it('keeps what an older server sends and leaves the rest unknown', () => {
    expect(
      parseHostMachineTotals({ totalMemory: 16, usedMemory: 4, cpuCoreCount: 2, loadAverage1m: 0 })
    ).toEqual({
      cpuPercent: null,
      cpuCores: 2,
      memory: { used: 4, total: 16 },
      swap: null,
      disk: null,
      loadAverage: null,
      outsideOrca: null,
      outsideQueue: null,
      heavyQueue: null
    })
  })

  it('rejects impossible values field by field instead of showing them', () => {
    expect(
      parseHostMachineTotals({
        totalMemory: 0,
        usedMemory: 0,
        cpuCoreCount: 1.5,
        cpuUsagePercent: 140,
        swapTotal: 4,
        swapUsed: 5,
        diskTotal: 100,
        diskUsed: -1,
        loadAverage: [1, '2', 3]
      })
    ).toEqual({
      cpuPercent: null,
      cpuCores: null,
      memory: null,
      swap: null,
      disk: null,
      loadAverage: null,
      outsideOrca: null,
      outsideQueue: null,
      heavyQueue: null
    })
    expect(parseHostMachineTotals('garbage').memory).toBeNull()
  })
})

describe('parseHostMachineTotals CPU cores', () => {
  const delivery = { used: 4.8, delivered: 6.5, short: true }
  const read = (cpuDelivery: unknown, cpuUsagePercent: number | undefined = 30) =>
    parseHostMachineTotals({ cpuCoreCount: 10, cpuUsagePercent, cpuDelivery }).hostCores

  it('takes the delivered cores as the total once more than 15% are missing', () => {
    expect(read(delivery)).toEqual({ used: 4.8, cores: 10, total: 6.5, percent: 74, short: true })
    expect(read({ ...delivery, delivered: 8.5 })).toMatchObject({ total: 10, percent: 48 })
  })

  it('counts only busy cores, from the percentage, where the host cannot measure delivery', () => {
    expect(read(null)).toEqual({ used: 3, cores: 10, total: 10, percent: 30, short: false })
    expect(read(null, -1)).toBeUndefined()
    expect(
      parseHostMachineTotals({ cpuCoreCount: 10, cpuDelivery: null }).hostCores
    ).toBeUndefined()
  })

  it('stays on the percentage for an older host, and for numbers that cannot be true', () => {
    expect(read(undefined)).toBeUndefined()
    expect(read({ ...delivery, delivered: 13 })).toBeUndefined()
    expect(read({ ...delivery, used: 7 })).toBeUndefined()
    expect(read({ used: 0, delivered: 0, short: true })).toBeUndefined()
    expect(parseHostMachineTotals({ cpuDelivery: delivery }).hostCores).toBeUndefined()
  })
})
