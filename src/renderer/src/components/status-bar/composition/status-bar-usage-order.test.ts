import { describe, expect, it } from 'vitest'
import type { ProviderRateLimits } from '#shared/agent-usage/rate-limits/rate-limit-types'
import { normalizeStatusBarUsageOrder } from '#shared/status-bar/status-bar-usage-order'
import type { UsageRowChip } from './status-bar-usage-chips'
import { usageChipsInFoldOrder } from './status-bar-usage-collapse'
import {
  getUsageChipOrderKey,
  moveUsageKeyByOffset,
  orderUsageRowChips,
  reorderUsageKeys
} from './status-bar-usage-order'

function chip(
  provider: ProviderRateLimits['provider'],
  opts?: { accountKey?: string; accountLabel?: string; selected?: boolean }
): UsageRowChip {
  const p: ProviderRateLimits = {
    provider,
    session: { usedPercent: 25, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: null,
    updatedAt: 1,
    error: null,
    status: 'ok'
  }
  return {
    id: opts?.selected || !opts?.accountKey ? provider : `${provider}:${opts.accountKey}`,
    p,
    ...(opts?.accountKey ? { accountKey: opts.accountKey } : {}),
    ...(opts?.accountLabel !== undefined ? { accountLabel: opts.accountLabel } : {}),
    ...(opts?.selected !== undefined ? { selected: opts.selected } : {})
  }
}

describe('status-bar usage order', () => {
  it('normalizes persisted order by trimming, deduplicating, and dropping invalid entries', () => {
    expect(
      normalizeStatusBarUsageOrder([' claude:work ', '', 42, 'claude:work', 'antigravity:a', null])
    ).toEqual(['claude:work', 'antigravity:a'])
    expect(normalizeStatusBarUsageOrder('not-an-array')).toEqual([])
  })

  it('uses a stable key that does not change when the selected account switches', () => {
    const selected = chip('claude', { accountKey: 'work', accountLabel: 'Work', selected: true })
    const unselected = chip('claude', { accountKey: 'work', accountLabel: 'Work', selected: false })
    expect(getUsageChipOrderKey(selected)).toBe('claude:work')
    expect(getUsageChipOrderKey(unselected)).toBe('claude:work')
    expect(getUsageChipOrderKey(chip('grok'))).toBe('grok')
  })

  it('folds another account before a selected one that is still loading', () => {
    const facts = (id: string) => ({ id, urgent: false, percentage: [true, true, true] as const })
    const answered = [
      chip('claude', { accountKey: 'work', accountLabel: 'Work', selected: true }),
      chip('claude', { accountKey: 'side', accountLabel: 'Side', selected: false })
    ]
    const waiting = [
      { provider: 'codex', chip: facts('codex:old') },
      { provider: 'codex', chip: facts('codex') }
    ]
    const order = usageChipsInFoldOrder(answered, [facts('claude'), facts('claude:side')], waiting)
    expect(order.map(({ id }) => id)).toEqual(['claude', 'codex', 'claude:side', 'codex:old'])
  })

  it('orders chips by saved order and appends newly added accounts at the end', () => {
    const chips = [
      chip('claude', { accountKey: 'work', accountLabel: 'Work', selected: true }),
      chip('claude', { accountKey: 'side', accountLabel: 'Side', selected: false }),
      chip('antigravity', { accountKey: 'agy1', accountLabel: 'AGY', selected: true }),
      chip('codex', { accountKey: 'new-acc', accountLabel: 'New', selected: true }),
      chip('grok')
    ]
    const ordered = orderUsageRowChips(chips, ['antigravity:agy1', 'claude:side', 'claude:work'])
    expect(ordered.map(getUsageChipOrderKey)).toEqual([
      'antigravity:agy1',
      'claude:side',
      'claude:work',
      'codex:new-acc',
      'grok'
    ])
  })

  it('respects saved account order when switching to active-account mode', () => {
    const activeChips = [
      chip('claude', { accountKey: 'work' }),
      chip('codex', { accountKey: 'alpha' }),
      chip('antigravity', { accountKey: 'agy1' })
    ]
    const ordered = orderUsageRowChips(activeChips, [
      'antigravity:agy1',
      'codex:beta',
      'claude:work'
    ])
    expect(ordered.map((c) => c.p.provider)).toEqual(['antigravity', 'codex', 'claude'])
  })

  it('reorders visible keys while keeping off-screen saved keys intact', () => {
    const visible = ['claude:work', 'claude:side', 'antigravity:agy1']
    const saved = ['claude:work', 'other-host:acc', 'claude:side']
    expect(reorderUsageKeys(visible, 'antigravity:agy1', 'claude:work', saved)).toEqual([
      'antigravity:agy1',
      'other-host:acc',
      'claude:work',
      'claude:side'
    ])
    expect(moveUsageKeyByOffset(visible, 'claude:side', -1, saved)).toEqual([
      'claude:side',
      'other-host:acc',
      'claude:work',
      'antigravity:agy1'
    ])
    expect(moveUsageKeyByOffset(visible, 'claude:work', -1, saved)).toBeNull()
    expect(moveUsageKeyByOffset(visible, 'antigravity:agy1', 1, saved)).toBeNull()
  })
})
