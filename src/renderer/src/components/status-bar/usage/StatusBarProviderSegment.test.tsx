// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import * as usageSections from '../composition/status-bar-usage-sections'
import { ProviderSegment } from './StatusBarProviderSegment'
import { UsageOverflowChip } from './usage-overflow-chip'

vi.mock('../composition/status-bar-usage-sections', async (importOriginal) => {
  const actual = await importOriginal<typeof usageSections>()
  return { ...actual, getStatusBarUsageSections: vi.fn(actual.getStatusBarUsageSections) }
})

const FABLE: ProviderRateLimits = {
  provider: 'claude',
  status: 'ok',
  session: null,
  weekly: null,
  fableWeekly: { usedPercent: 96, windowMinutes: 10_080, resetsAt: null, resetDescription: null },
  updatedAt: 1,
  error: null
}

beforeEach(() => vi.mocked(usageSections.getStatusBarUsageSections).mockClear())
afterEach(cleanup)

function chipTitle(container: HTMLElement): string | null {
  return container.firstElementChild?.getAttribute('title') ?? null
}

it('titles a compact chip from the sections it already derived', () => {
  const { container } = render(
    <ProviderSegment p={FABLE} mode="compact" display="used" hostLabel="build-box" />
  )
  expect(chipTitle(container)).toBe('Claude Fable 96% used\nbuild-box')
  expect(usageSections.getStatusBarUsageSections).toHaveBeenCalledTimes(1)
})

it('builds no tooltip for an off-layout measuring chip', () => {
  const { container } = render(
    <ProviderSegment p={FABLE} mode="compact" display="used" measuring countdownActive={false} />
  )
  expect(chipTitle(container)).toBeNull()
  expect(usageSections.getStatusBarUsageSections).toHaveBeenCalledTimes(1)
})

it('keeps naming hidden providers in the overflow chip tooltip', () => {
  const { container } = render(
    <UsageOverflowChip hidden={[{ p: FABLE }]} chipCount={2} display="used" />
  )
  expect(chipTitle(container)).toBe('Also: Claude Fable 96% used')
})

it('renders Antigravity account chip with border, activity ring, name, and per-window bars', () => {
  const agy: ProviderRateLimits = {
    provider: 'antigravity',
    status: 'ok',
    session: null,
    weekly: null,
    buckets: [
      {
        name: 'Gemini 5h',
        group: 'Gemini',
        usedPercent: 32,
        windowMinutes: 300,
        resetsAt: null,
        resetDescription: null
      },
      {
        name: 'Claude/GPT 5h',
        group: 'Claude/GPT',
        usedPercent: 50,
        windowMinutes: 300,
        resetsAt: null,
        resetDescription: null
      }
    ],
    updatedAt: 1,
    error: null
  }
  const { container } = render(
    <ProviderSegment
      p={agy}
      accountLabel="gabriel"
      selected
      mode="verbose"
      display="used"
      sessions={[
        {
          key: 'chat:agy-1',
          provider: 'antigravity',
          account: { kind: 'selected' },
          state: 'working',
          title: 'VPS worker',
          workspaceId: 'ws-1',
          since: 1,
          open: { kind: 'chat', workspaceId: 'ws-1', sessionId: 'agy-1' }
        }
      ]}
    />
  )
  expect(container.querySelector('[data-usage-account-chip]')).not.toBeNull()
  expect(container.querySelector('[data-usage-activity="working"]')).not.toBeNull()
  expect(container.textContent).toContain('gabriel')
  expect(container.textContent).toContain('Gemini 5h')
  expect(container.textContent).toContain('32%')
  expect(container.textContent).toContain('Claude/GPT 5h')
  expect(container.textContent).toContain('50%')
  // Wide account chips render a progress bar per window, matching Claude's ChipWindow layout.
  expect(container.querySelectorAll('[data-usage-bar]').length).toBe(2)
})
