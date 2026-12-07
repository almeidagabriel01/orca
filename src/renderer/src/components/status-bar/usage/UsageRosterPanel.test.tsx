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

it('does not mount account drill-ins while the owner cannot provide account actions', () => {
  function Panel({ available }: { available: boolean }) {
    return (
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
                  weekly: null,
                  error: 'Unavailable',
                  updatedAt: 1,
                  usageMetadata: { unverifiableOwner: true }
                }
              ]}
              display="used"
              statusBarUsageMode="verbose"
              actionsAvailable={available}
              isRefreshing={false}
              onStatusBarUsageModeChange={() => {}}
              onRefresh={() => {}}
              onOpenProvider={() => {}}
              onSignIn={() => {}}
              canSignIn={() => false}
              onManageAccounts={() => {}}
              onUsageDetails={() => {}}
              renderRow={() => <button>Host account drill-in</button>}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      </TooltipProvider>
    )
  }
  const { rerender } = render(<Panel available={false} />)
  expect(screen.queryByRole('button', { name: 'Host account drill-in' })).toBeNull()
  rerender(<Panel available />)
  expect(screen.getByRole('button', { name: 'Host account drill-in' })).toBeTruthy()
})

it('respects custom order, supports keyboard reordering, and resets to default order', () => {
  const onOrderChange = vi.fn()
  const claude = {
    provider: 'claude' as const,
    status: 'ok' as const,
    session: { usedPercent: 10, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: null,
    error: null,
    updatedAt: 1
  }
  const codex = {
    provider: 'codex' as const,
    status: 'ok' as const,
    session: { usedPercent: 80, windowMinutes: 300, resetsAt: null, resetDescription: null },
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
              { id: 'claude', p: claude, accountKey: 'work', accountLabel: 'Work', selected: true },
              { id: 'codex', p: codex, accountKey: 'alpha', accountLabel: 'Alpha', selected: true }
            ]}
            display="used"
            statusBarUsageMode="verbose"
            usageOrder={['claude:work', 'codex:alpha']}
            onUsageOrderChange={onOrderChange}
            isRefreshing={false}
            onStatusBarUsageModeChange={() => {}}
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

  const resetButton = document.querySelector('[data-usage-reset-order]') as HTMLButtonElement
  expect(resetButton).toBeTruthy()
  fireEvent.click(resetButton)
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
                  // ast-grep-ignore: test-no-wall-clock -- the panel shows ages relative to the real clock
                  resetsAt: Date.now() + 1e8,
                  resetDescription: null
                },
                error: 'Claude usage updates the next time Claude runs.',
                // ast-grep-ignore: test-no-wall-clock -- the panel shows ages relative to the real clock
                updatedAt: Date.now() - 22 * 3_600_000,
                usageMetadata: { failureKind: 'stale-token' }
              }
            ]}
            display="used"
            statusBarUsageMode="verbose"
            isRefreshing={false}
            onStatusBarUsageModeChange={() => {}}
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
