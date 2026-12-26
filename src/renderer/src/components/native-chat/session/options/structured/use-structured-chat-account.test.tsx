// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import {
  rememberLastKnownChatSelection,
  resetLastKnownChatSelectionsForTests
} from '@/runtime/native-chat/session-identity/last-known-chat-selection'

const { capabilityOf } = vi.hoisted(() => ({
  capabilityOf: vi.fn((_capability: string): string => 'supported')
}))
vi.mock('@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability', () => ({
  useStructuredAgentSessionHostCapabilityState: (_target: unknown, capability: string) =>
    capabilityOf(capability),
  structuredAgentSessionHostKey: (target: { kind: string; environmentId?: string }) =>
    target.kind === 'local' ? 'local' : (target.environmentId ?? 'remote')
}))

vi.mock('@/store/use-app-store-keys', () => ({
  useAppStoreKey: () => undefined
}))

import { useStructuredChatAccount } from './use-structured-chat-account'

const REMOTE_TARGET = { kind: 'environment' as const, environmentId: 'env-remote' }

describe('useStructuredChatAccount hydration without default flash', () => {
  beforeEach(() => {
    resetLastKnownChatSelectionsForTests()
    capabilityOf.mockImplementation(() => 'supported')
  })

  it('shows the cached real account immediately on frame 0 even before fence/options hydrate', () => {
    rememberLastKnownChatSelection(REMOTE_TARGET, 'bot-pallas-home', {
      agent: 'claude',
      accountChoice: 'borage',
      model: 'claude-opus-4-6'
    })

    const { result } = renderHook(() =>
      useStructuredChatAccount({
        agent: 'claude',
        sessionId: 'bot-pallas-home',
        target: REMOTE_TARGET,
        fence: null,
        hostChoice: undefined,
        hostStatusChoice: undefined,
        optionsAnswerPresent: false,
        sessionNeverStarted: undefined,
        reread: () => {}
      })
    )

    expect(result.current?.choice).toBe('borage')
    expect(result.current?.loading).toBeUndefined()
  })

  it('stays in a neutral loading state when uncached and hydrating, then shows the authoritative account', () => {
    const { result, rerender } = renderHook(
      (props: { hostStatusChoice?: string; optionsAnswerPresent?: boolean }) =>
        useStructuredChatAccount({
          agent: 'claude',
          sessionId: 'bot-brand-new-uncached',
          target: REMOTE_TARGET,
          fence: null,
          hostChoice: undefined,
          hostStatusChoice: props.hostStatusChoice,
          optionsAnswerPresent: props.optionsAnswerPresent ?? false,
          sessionNeverStarted: undefined,
          reread: () => {}
        }),
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: partial test fixture, only these fields are read
      { initialProps: { hostStatusChoice: undefined as string | undefined } }
    )

    expect(result.current?.loading).toBe(true)

    rerender({ hostStatusChoice: 'borage' })
    expect(result.current?.loading).toBeUndefined()
    expect(result.current?.choice).toBe('borage')
  })

  const codexChat = (fence: number | null, sessionNeverStarted: boolean | undefined) =>
    renderHook(() =>
      useStructuredChatAccount({
        agent: 'codex',
        sessionId: 'codex-chat',
        target: REMOTE_TARGET,
        fence,
        hostChoice: undefined,
        sessionNeverStarted,
        reread: () => {}
      })
    ).result.current

  it('keeps the account of a Codex chat whose create has not answered yet', () => {
    expect(codexChat(null, undefined)).toMatchObject({ target: REMOTE_TARGET, lock: 'notReady' })
  })

  it('lets a Codex chat that never ran pick its account only on a server that takes one', () => {
    expect(codexChat(1, true).lock).toBeUndefined()
    capabilityOf.mockImplementation((capability) =>
      capability === 'agentSession.codex-chat-account.v1' ? 'unsupported' : 'supported'
    )
    expect(codexChat(1, true).lock).toBe('serverOld')
    // Once it ran, the move to another account is an older ability.
    expect(codexChat(1, false).lock).toBeUndefined()
  })
})
