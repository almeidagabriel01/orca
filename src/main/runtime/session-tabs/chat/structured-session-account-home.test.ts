import { describe, expect, it } from 'vitest'
import { launchAccountHomeReadPurpose } from './structured-session-account-home-purpose'

describe('launchAccountHomeReadPurpose', () => {
  it('uses catalog for Antigravity on cross-agent switch while keeping existing chats pinned on reads', () => {
    const antigravity = { followsSelectionBeforeFirstTurn: true as const }
    expect(launchAccountHomeReadPurpose(antigravity, 2, 'read')).toBeNull()
    expect(launchAccountHomeReadPurpose(antigravity, 2, 'identity')).toBeNull()
    expect(launchAccountHomeReadPurpose(antigravity, 0, 'switch')).toBe('catalog')
  })

  it('uses identity on cross-agent switch for agents without launchFollowsSelection', () => {
    const pi = {}
    expect(launchAccountHomeReadPurpose(pi, 0, 'read')).toBeNull()
    expect(launchAccountHomeReadPurpose(pi, 0, 'identity')).toBeNull()
    expect(launchAccountHomeReadPurpose(pi, 0, 'switch')).toBe('identity')
  })

  it('preserves read/identity for agents that follow selection', () => {
    const codex = { launchFollowsSelection: () => true }
    expect(launchAccountHomeReadPurpose(codex, 1, 'read')).toBe('read')
    expect(launchAccountHomeReadPurpose(codex, 1, 'identity')).toBe('identity')
    expect(launchAccountHomeReadPurpose(codex, 0, 'switch')).toBe('identity')
  })
})
