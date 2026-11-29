import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { renderResourceUsageSummary } from './resource-usage-popover-summary'
import { ResourceHostCards } from './resource-usage-hosts-summary'
import { ResourceUsageStatusSegment } from '../ResourceUsageStatusSegment'
import type { MemorySnapshot } from '../../../../../../shared/diagnostics/process-stats-types'
import {
  getRuntimeHostResourceNotice,
  parseHostMachineTotals
} from '../../host-connections/runtime-host-resources'
import type { ResourceHostSummary } from './resource-host-summary'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

const GIB = 1024 ** 3

const GiB = 1024 * 1024 * 1024
const MiB = 1024 * 1024
const HOST_36_GB = 36 * GiB

const typicalOwnerSplit = {
  orca: { memory: Math.round(5.92 * GiB) },
  agents: { memory: Math.round(13.54 * GiB) },
  yourProcesses: { memory: Math.round(30.1 * MiB) }
}

const lightOwnerSplit = {
  orca: { memory: Math.round(1.1 * GiB) },
  agents: { memory: Math.round(420 * MiB) },
  yourProcesses: { memory: 0 }
}

const overRamOwnerSplit = {
  orca: { memory: 8 * GiB },
  agents: { memory: 29 * GiB },
  yourProcesses: { memory: 3 * GiB }
}

const longLabelOverrides: Record<string, string> = {
  'resourceManager.memory': 'Speicherauslastung',
  'resourceManager.owner.orca': 'Orca-App',
  'resourceManager.owner.agents': 'KI-Agenten',
  'resourceManager.owner.otherTerminals': 'Weitere Terminalprozesse'
}

const longLabelTranslate: Translate = (key, fallback, options) =>
  longLabelOverrides[key] ?? translate(key, fallback, options)

export const ownerBreakdown = defineFixture({
  // Popover is 26rem (416px) wide; the frame adds 16px padding on each side.
  width: 448,
  render: () =>
    renderResourceUsageSummary({
      ownerSplit: typicalOwnerSplit,
      hostTotalMemory: HOST_36_GB,
      commitBadgeLabel: null,
      commitToneClass: null,
      orphanCount: 0
    })
})

export const lightUsage = defineFixture({
  width: 448,
  render: () =>
    renderResourceUsageSummary({
      ownerSplit: lightOwnerSplit,
      hostTotalMemory: HOST_36_GB,
      commitBadgeLabel: null,
      commitToneClass: null,
      orphanCount: 0
    })
})

export const unknownCapacity = defineFixture({
  width: 448,
  render: () =>
    renderResourceUsageSummary({
      ownerSplit: typicalOwnerSplit,
      commitBadgeLabel: null,
      commitToneClass: null,
      orphanCount: 0
    })
})

export const overRamUsage = defineFixture({
  width: 448,
  render: () =>
    renderResourceUsageSummary({
      ownerSplit: overRamOwnerSplit,
      hostTotalMemory: HOST_36_GB,
      commitBadgeLabel: '34.20 GB',
      commitToneClass: 'text-red-500',
      orphanCount: 1
    })
})

export const narrowLongLabels = defineFixture({
  // The fixture frame adds 16px on each side of the 320px summary.
  width: 352,
  render: () =>
    renderResourceUsageSummary(
      {
        ownerSplit: typicalOwnerSplit,
        hostTotalMemory: HOST_36_GB,
        commitBadgeLabel: null,
        commitToneClass: null,
        orphanCount: 0
      },
      longLabelTranslate
    )
})

export const orphanSummary = defineFixture({
  width: 420,
  render: () =>
    renderResourceUsageSummary({
      ownerSplit: typicalOwnerSplit,
      hostTotalMemory: HOST_36_GB,
      commitBadgeLabel: null,
      commitToneClass: null,
      orphanCount: 2
    })
})

const windowsSnapshot: MemorySnapshot = {
  app: {
    cpu: 138,
    memory: 2147483648,
    main: { cpu: 38, memory: 536870912 },
    renderer: { cpu: 100, memory: 1610612736 },
    other: { cpu: 0, memory: 0 },
    history: []
  },
  worktrees: [],
  host: {
    totalMemory: 17179869184,
    freeMemory: 8589934592,
    availableMemory: 8589934592,
    availableMemorySource: 'free-memory',
    usedMemory: 8589934592,
    memoryUsagePercent: 50,
    cpuCoreCount: 8,
    loadAverage1m: 0
  },
  processMemoryMetric: 'working-set',
  processCommitMetric: 'private-bytes',
  totalCpu: 138,
  totalMemory: 2147483648,
  totalPrivateMemory: 3221225472,
  collectedAt: 1
}

const typicalPopoverSnapshot: MemorySnapshot = {
  app: {
    cpu: 0.4,
    memory: typicalOwnerSplit.orca.memory,
    main: { cpu: 0.1, memory: Math.round(1.42 * GiB) },
    renderer: { cpu: 0.3, memory: Math.round(4.5 * GiB) },
    other: { cpu: 0, memory: 0 },
    history: []
  },
  agentProcesses: {
    cpu: 4.2,
    memory: typicalOwnerSplit.agents.memory
  },
  worktrees: [
    {
      worktreeId: 'ws-orca',
      worktreeName: 'orca',
      repoId: 'repo-orca',
      repoName: 'orca',
      cpu: 0,
      memory: typicalOwnerSplit.yourProcesses.memory,
      sessions: [
        {
          sessionId: 'term-1',
          paneKey: null,
          pid: 4201,
          cpu: 0,
          memory: typicalOwnerSplit.yourProcesses.memory
        }
      ],
      history: []
    }
  ],
  host: {
    totalMemory: HOST_36_GB,
    freeMemory: 8 * GiB,
    availableMemory: 14 * GiB,
    availableMemorySource: 'free-memory',
    usedMemory: 22 * GiB,
    memoryUsagePercent: 61,
    cpuCoreCount: 14,
    loadAverage1m: 2.1
  },
  processMemoryMetric: 'footprint',
  totalCpu: 4.6,
  totalMemory:
    typicalOwnerSplit.orca.memory +
    typicalOwnerSplit.agents.memory +
    typicalOwnerSplit.yourProcesses.memory,
  collectedAt: 1
}

const crowdedSnapshot: MemorySnapshot = {
  ...windowsSnapshot,
  worktrees: Array.from({ length: 15 }, (_, index) => ({
    worktreeId: `workspace-${index + 1}`,
    worktreeName: `Workspace ${index + 1}`,
    repoId: 'fixture-project',
    repoName: 'Project',
    cpu: 0,
    memory: 0,
    sessions: [],
    history: []
  }))
}

export const typicalPopover = defineFixture({
  width: 448,
  store: { memorySnapshot: typicalPopoverSnapshot, workspaceSessionReady: true },
  setup: () => {
    window.api.memory.getSnapshot = async () => typicalPopoverSnapshot
    window.api.pty.listSessions = async () => []
  },
  render: () => (
    <div className="flex h-96 items-end justify-end">
      <ResourceUsageStatusSegment />
    </div>
  ),
  interact: (frame) => {
    frame.querySelector<HTMLButtonElement>('button')?.click()
  }
})

export const stalePopover = defineFixture({
  ...typicalPopover,
  setup: () => {
    typicalPopover.setup?.()
    window.api.pty.listSessions = async () => {
      throw new Error('Fixture PTY inventory unavailable')
    }
  }
})

export const shortWindowPopover = defineFixture({
  width: 440,
  store: { memorySnapshot: crowdedSnapshot, workspaceSessionReady: true },
  setup: () => {
    window.api.memory.getSnapshot = async () => crowdedSnapshot
    window.api.pty.listSessions = async () => []
  },
  render: () => (
    <div className="flex h-90 items-end justify-end">
      <ResourceUsageStatusSegment />
    </div>
  ),
  interact: async (frame) => {
    frame.querySelector<HTMLButtonElement>('button')?.click()
    await new Promise(requestAnimationFrame)
    const popover = document.querySelector<HTMLElement>('[data-slot="popover-content"]')
    if (popover) {
      popover.style.maxHeight = '320px'
    }
  }
})

export const shortWindowOrphanCleanup = defineFixture({
  ...shortWindowPopover,
  setup: () => {
    shortWindowPopover.setup?.()
    window.api.pty.listSessions = async () => [
      { id: 'fixture-orphan', cwd: '/workspace', title: 'Terminal', agentOwnership: 'absent' }
    ]
  }
})

export const hostsSummary = defineFixture({
  width: 448,
  render: () => (
    <ResourceHostCards
      hosts={[
        {
          id: 'local',
          label: 'This computer',
          isLocal: true,
          orca: { cpu: 18.4, memory: 1288490188 },
          machine: {
            cpuPercent: 23.4,
            cpuCores: 8,
            memory: { used: 12.1 * GIB, total: 16 * GIB },
            swap: { used: 1.2 * GIB, total: 4 * GIB },
            disk: { used: 210 * GIB, total: 460 * GIB },
            loadAverage: [2.41, 1.97, 1.62],
            outsideOrca: null,
            heavyQueue: {
              readAt: 0,
              slots: 2,
              controls: true,
              jobs: [
                { status: 'running', slot: 1 },
                { status: 'running', slot: 2 },
                { status: 'waiting', slot: null },
                { status: 'waiting', slot: null },
                { status: 'waiting', slot: null }
              ].map((job, index) => ({
                ...job,
                pid: index + 1,
                status: job.status === 'running' ? ('running' as const) : ('waiting' as const),
                position: job.slot === null ? index - 1 : null,
                ordered: job.slot === null,
                direct: false,
                extra: false,
                queuedAt: 0,
                startedAt: null,
                cwd: '/',
                command: 'pnpm test'
              }))
            }
          },
          counts: { terminals: 5, agents: 2, commands: 1 },
          notice: null
        },
        {
          id: 'env-build',
          label: 'build-box',
          isLocal: false,
          orca: { cpu: 3.1, memory: 412316860 },
          // Older server: RAM, cores and nothing else.
          machine: {
            cpuPercent: null,
            cpuCores: 4,
            memory: { used: 2.6 * GIB, total: 7.8 * GIB },
            swap: null,
            disk: null,
            loadAverage: null,
            outsideOrca: null,
            heavyQueue: null
          },
          counts: { terminals: 3, agents: 1, commands: 0 },
          notice: null
        },
        {
          id: 'env-old',
          label: 'old-server',
          isLocal: false,
          orca: null,
          machine: null,
          counts: null,
          notice: 'Update old-server to see its resources.'
        }
      ]}
    />
  )
})

const hostMachine = parseHostMachineTotals({
  totalMemory: 32 * GIB,
  usedMemory: 21 * GIB,
  cpuCoreCount: 8,
  cpuUsagePercent: 46,
  loadAverage: [3.1, 2.4, 2]
})
// A paired server that predates sending chats: sampled, with its chat workers missing.
const olderServer = {
  status: 'sampled' as const,
  worktrees: [],
  app: { cpu: 4, memory: 0.6 * GIB },
  machine: hostMachine,
  chatsIncluded: false
}
const chatsNoticeHosts: ResourceHostSummary[] = [
  {
    id: 'local',
    label: 'This computer',
    isLocal: true,
    orca: { cpu: 18, memory: 1.2 * GIB },
    machine: hostMachine,
    counts: { terminals: 4, agents: 2, commands: 1 },
    notice: null
  },
  {
    id: 'env-vps',
    label: 'vps',
    isLocal: false,
    orca: olderServer.app,
    machine: olderServer.machine,
    counts: { terminals: 3, agents: 1, commands: 0 },
    notice: getRuntimeHostResourceNotice(olderServer, 'vps')
  }
]

export const hostChatsUpdate = defineFixture({
  width: 448,
  render: () => <ResourceHostCards hosts={chatsNoticeHosts} />
})

export const hostChatsUpdateNarrow = defineFixture({ ...hostChatsUpdate, width: 320 })
