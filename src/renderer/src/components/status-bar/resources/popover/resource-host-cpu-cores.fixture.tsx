import { i18n, loadRendererUiLanguage } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import type { HeavyCommandQueue } from '../../../../../../shared/diagnostics/process-stats-types'
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { parseHostMachineTotals } from '../../host-connections/runtime-host-resources'
import { ResourceHostCards } from './resource-usage-hosts-summary'

const GB = 1024 ** 3

const queue: HeavyCommandQueue = {
  readAt: 0,
  slots: 3,
  jobs: [],
  controls: false,
  capacity: {
    memAvailMB: 9_000,
    marginMB: 2_000,
    reservedMB: 0,
    cpuBusy: 8.7,
    ncpu: 12,
    maxCpu: 12,
    cap: 3
  }
}

function card(
  cpuDelivery: { used: number; delivered: number; short: boolean } | null,
  label = 'build-server',
  cpuCoreCount = 12
) {
  return {
    id: 'local',
    label,
    isLocal: true,
    orca: null,
    counts: { terminals: 4, agents: 2, commands: 1 },
    problem: null,
    machine: {
      ...parseHostMachineTotals({
        cpuCoreCount,
        cpuUsagePercent: 37,
        cpuDelivery,
        usedMemory: 18 * GB,
        totalMemory: 48 * GB,
        swapUsed: 1 * GB,
        swapTotal: 8 * GB,
        diskUsed: 210 * GB,
        diskTotal: 500 * GB,
        loadAverage: [8.7, 7.9, 7.2]
      }),
      heavyQueue: queue
    }
  }
}

const withLoss = [card({ used: 4.8, delivered: 6.5, short: true }, 'server')]
const noLoss = [card({ used: 4.8, delivered: 11.9, short: false }, 'server')]
// A host with no procfs: busy cores only, taken from the CPU percentage.
const noMeasure = [card(null, 'Mac', 10)]

function inPortuguese(hosts: ReturnType<typeof card>[], width: number) {
  return defineFixture({
    width,
    setup: () => {
      useAppStore.setState((state) => ({
        settings: state.settings && { ...state.settings, uiLanguage: 'pt' }
      }))
    },
    render: () => <ResourceHostCards hosts={hosts} />,
    interact: async () => {
      await i18n.changeLanguage(await loadRendererUiLanguage('pt'))
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
  })
}

export const coresLost = inPortuguese(withLoss, 512)
export const coresLostNarrow = inPortuguese(withLoss, 320)
export const coresFull = inPortuguese(noLoss, 512)
export const coresFullNarrow = inPortuguese(noLoss, 320)
export const coresMac = inPortuguese(noMeasure, 512)
export const coresMacNarrow = inPortuguese(noMeasure, 320)
