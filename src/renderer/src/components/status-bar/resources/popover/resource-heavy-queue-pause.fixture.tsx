import React from 'react'
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { i18n, loadRendererUiLanguage } from '@/i18n/i18n'
import type { HeavyCommandJob } from '../../../../../../shared/diagnostics/process-stats-types'
import type { ResourceHostSummary } from './resource-host-summary'
import { ResourceHostCards } from './resource-usage-hosts-summary'

// Worst cases for one queue row: the workspace and command must stay readable and the actions reachable.
const NOW = 1_795_450_000_000
const MIN = 60_000
const GIB = 1024 ** 3

const job = (pid: number, fields: Partial<HeavyCommandJob>): HeavyCommandJob => ({
  pid,
  status: 'running',
  slot: 1,
  position: null,
  ordered: false,
  direct: false,
  extra: false,
  queuedAt: NOW - 9 * MIN,
  startedAt: NOW - 6 * MIN,
  cwd: '/home/dev/projects/app',
  command: 'pnpm build',
  workspace: { worktreeId: 'wt', repoName: 'shop', worktreeName: 'checkout' },
  ...fields
})

const host: ResourceHostSummary = {
  id: 'env-extreme',
  label: 'vps',
  isLocal: false,
  orca: { cpu: 3, memory: 0.4 * GIB },
  machine: {
    cpuPercent: 71,
    cpuCores: 8,
    memory: { used: 20 * GIB, total: 32 * GIB },
    swap: { used: 0, total: 0 },
    disk: { used: 120 * GIB, total: 193 * GIB },
    loadAverage: [5, 4, 3],
    outsideOrca: null,
    heavyQueue: {
      readAt: NOW,
      slots: 1,
      controls: true,
      canStop: true,
      capacity: {
        memAvailMB: 8400,
        marginMB: 1024,
        reservedMB: 6200,
        cpuBusy: 13.4,
        ncpu: 16,
        maxCpu: 14,
        cap: 4
      },
      priorityProjects: [{ name: 'shop', until: null, pauseOthers: true }],
      jobs: [
        job(1, {
          pausedAt: NOW - MIN,
          pausedBy: 'freio',
          pauseWhy: 'CPU',
          frozen: { memMB: 512, swapMB: 2048, containers: 0 }
        }),
        job(2, { slot: 2, command: 'pnpm test', projectPriority: 'shop' }),
        job(3, {
          status: 'waiting',
          slot: null,
          position: 1,
          ordered: true,
          startedAt: null,
          projectPriority: 'shop',
          command: 'pnpm lint'
        })
      ]
    }
  },
  counts: { terminals: 1, agents: 0, commands: 1 },
  problem: null
}

// Opens the ⋯ menu on one row: 0 is the running slot, 3 the flock job still waiting.
const openMenu =
  (rowIndex: number) =>
  async (frame: HTMLElement): Promise<void> => {
    frame
      .querySelectorAll('[data-queue-row]')
      [rowIndex]?.querySelector('[data-queue-menu]')
      ?.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' })
      )
    await new Promise((resolve) => setTimeout(resolve, 150))
  }

// The same views in Portuguese, whose longer words must not be cut either.
const inPortuguese =
  (then?: (frame: HTMLElement) => void | Promise<void>) =>
  async (frame: HTMLElement): Promise<void> => {
    await i18n.changeLanguage(await loadRendererUiLanguage('pt'))
    await new Promise(requestAnimationFrame)
    await then?.(frame)
  }

const render = (): React.JSX.Element => <ResourceHostCards hosts={[host]} />

export const pausedPt = defineFixture({ width: 512, render, interact: inPortuguese() })
export const pausedMenuPt = defineFixture({
  width: 512,
  render,
  interact: inPortuguese(openMenu(0))
})
export const runningMenuPt = defineFixture({
  width: 512,
  render,
  interact: inPortuguese(openMenu(1))
})
export const priorityMenuPt = defineFixture({
  width: 512,
  render,
  interact: inPortuguese(openMenu(2))
})
