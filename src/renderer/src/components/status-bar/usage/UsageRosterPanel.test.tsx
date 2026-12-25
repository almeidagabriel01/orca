// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../../ui/dropdown-menu'
import { TooltipProvider } from '../../ui/tooltip'
import { UsageRosterPanel } from './UsageRosterPanel'

vi.mock('./usage-meter', () => ({
  UsageDisplayToggle: () => null,
  UsageBar: () => null,
  UsageValue: () => null
}))
afterEach(cleanup)

// The panel shows ages relative to the real clock.
const NOW = vi.getRealSystemTime()

it('respects custom order, supports keyboard reordering, and resets to default order', () => {
  const onOrderChange = vi.fn()
  const claude = {
    provider: 'claude' as const,
    status: 'ok' as const,
    session: {
      usedPercent: 10,
      windowMinutes: 300,
      resetsAt: null,
      resetDescription: null
    },
    weekly: null,
    error: null,
    updatedAt: 1
  }
  const codex = {
    provider: 'codex' as const,
    status: 'ok' as const,
    session: {
      usedPercent: 80,
      windowMinutes: 300,
      resetsAt: null,
      resetDescription: null
    },
    weekly: null,
    error: null,
    updatedAt: 1
  }
  render(
    <TooltipProvider>
      <DropdownMenu open>
        <DropdownMenuTrigger>Usage</DropdownMenuTrigger>
        <DropdownMenuContent>
          <UsageRosterPanel
            providers={[claude, codex]}
            accountRows={[
              {
                id: 'claude',
                p: claude,
                accountKey: 'work',
                accountLabel: 'Work',
                selected: true
              },
              {
                id: 'codex',
                p: codex,
                accountKey: 'alpha',
                accountLabel: 'Alpha',
                selected: true
              }
            ]}
            display="used"
            statusBarUsageMode="verbose"
            usageOrder={['claude:work', 'codex:alpha']}
            onUsageOrderChange={onOrderChange}
            isRefreshing={false}
            onRefresh={() => {}}
            onOpenProvider={() => {}}
            onSignIn={() => {}}
            canSignIn={() => false}
            onManageAccounts={() => {}}
            onUsageDetails={() => {}}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </TooltipProvider>
  )

  const grips = document.querySelectorAll('[data-usage-reorder-grip]')
  expect(grips.length).toBe(2)
  fireEvent.keyDown(grips[1]!, { key: 'ArrowUp', altKey: true })
  expect(onOrderChange).toHaveBeenCalledWith(['codex:alpha', 'claude:work'])

  const resetButton = document.querySelector<HTMLButtonElement>('[data-usage-reset-order]')
  expect(resetButton).toBeTruthy()
  fireEvent.click(resetButton!)
  expect(onOrderChange).toHaveBeenCalledWith([])
})

it('flags an old reading from a failed read with its age, reason and a retry', () => {
  const onRefresh = vi.fn()
  render(
    <TooltipProvider>
      <DropdownMenu open>
        <DropdownMenuTrigger>Usage</DropdownMenuTrigger>
        <DropdownMenuContent>
          <UsageRosterPanel
            providers={[
              {
                provider: 'claude',
                status: 'error',
                session: null,
                weekly: {
                  usedPercent: 100,
                  windowMinutes: 10080,
                  resetsAt: NOW + 1e8,
                  resetDescription: null
                },
                error: 'Claude usage updates the next time Claude runs.',
                updatedAt: NOW - 22 * 3_600_000,
                usageMetadata: { failureKind: 'stale-token' }
              }
            ]}
            display="used"
            statusBarUsageMode="verbose"
            isRefreshing={false}
            onRefresh={onRefresh}
            onOpenProvider={() => {}}
            onSignIn={() => {}}
            canSignIn={() => false}
            onManageAccounts={() => {}}
            onUsageDetails={() => {}}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </TooltipProvider>
  )
  expect(screen.getByText(/Last updated 22h ago · Updates when Claude runs/)).toBeTruthy()
  fireEvent.click(screen.getByText('Try again'))
  expect(onRefresh).toHaveBeenCalledTimes(1)
})
