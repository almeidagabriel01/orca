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

// The longest headline of a 12-core machine: a total with a decimal, fully used.
const withLoss = [card({ used: 10.1, delivered: 10.1, short: true }, 'server')]
const noLoss = [card({ used: 4.8, delivered: 11.9, short: false }, 'server')]
// A host with no procfs: busy cores only, taken from the CPU percentage.
const noMeasure = [card(null, 'Mac', 10)]

/** Fails the shot when the CPU headline wraps, drops under its label or overflows. */
function assertCpuHeadlineFits(frame: HTMLElement): void {
  const value = frame.querySelector<HTMLElement>('[data-cpu-cores-value]')
  const row = value?.parentElement
  if (!value || !row) {
    throw new Error('The CPU headline is missing')
  }
  const range = document.createRange()
  range.selectNodeContents(value)
  const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.bottom))).size
  const { width, top } = value.getBoundingClientRect()
  const dropped = Math.abs(top - (row.firstElementChild?.getBoundingClientRect().top ?? top)) > 2
  if (lines !== 1 || dropped || width > row.clientWidth || row.scrollWidth > row.clientWidth) {
    throw new Error(
      `The CPU headline does not fit: ${lines} lines, dropped ${dropped}, ${width}/${row.clientWidth}px: ${value.textContent}`
    )
  }
}

function inLanguage(language: 'pt' | 'de', hosts: ReturnType<typeof card>[], width: number) {
  return defineFixture({
    width,
    setup: () => {
      useAppStore.setState((state) => ({
        settings: state.settings && { ...state.settings, uiLanguage: language }
      }))
    },
    render: () => <ResourceHostCards hosts={hosts} />,
    interact: async (frame) => {
      await i18n.changeLanguage(await loadRendererUiLanguage(language))
      await new Promise((resolve) => setTimeout(resolve, 300))
      assertCpuHeadlineFits(frame)
    }
  })
}

// 480 is the popover's width, 320 a squeezed one.
export const coresLost = inLanguage('pt', withLoss, 480)
export const coresLostNarrow = inLanguage('pt', withLoss, 320)
export const coresLostGerman = inLanguage('de', withLoss, 480)
export const coresLostGermanNarrow = inLanguage('de', withLoss, 320)
export const coresFull = inLanguage('pt', noLoss, 480)
export const coresMac = inLanguage('pt', noMeasure, 480)
