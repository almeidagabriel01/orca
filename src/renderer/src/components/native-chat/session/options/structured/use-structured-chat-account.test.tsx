// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, renderHook, screen } from '@testing-library/react'
import {
  rememberLastKnownChatSelection,
  resetLastKnownChatSelectionsForTests
} from '@/runtime/native-chat/session-identity/last-known-chat-selection'

vi.mock('@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability', () => ({
  useStructuredAgentSessionHostCapabilityState: () => 'supported',
  structuredAgentSessionHostKey: (target: { kind: string; environmentId?: string }) =>
    target.kind === 'local' ? 'local' : (target.environmentId ?? 'remote')
}))

vi.mock('@/runtime/native-chat/agent-catalogs/chat-provider-agents', () => ({
  chatProviderAgents: () => ['claude', 'antigravity'],
  useHostStructuredAgentsVersion: () => 0
}))

vi.mock('@/store/use-app-store-keys', () => ({
  useAppStoreKey: () => undefined
}))

import { useStructuredChatAccount } from './use-structured-chat-account'
import { NativeChatAgentSwitchMenuView } from '../../../composer/controls/NativeChatAgentSwitchMenu'

const VPS_TARGET = { kind: 'environment' as const, environmentId: 'env-vps' }

describe('useStructuredChatAccount hydration without default flash', () => {
  beforeEach(() => {
    resetLastKnownChatSelectionsForTests()
  })

  it('shows the cached real account immediately on frame 0 even before fence/options hydrate', () => {
    rememberLastKnownChatSelection(VPS_TARGET, 'bot-proops-home', {
      agent: 'claude',
      accountChoice: 'beyond',
      model: 'claude-opus-4-6'
    })

    const { result } = renderHook(() =>
      useStructuredChatAccount({
        agent: 'claude',
        sessionId: 'bot-proops-home',
        target: VPS_TARGET,
        fence: null,
        hostChoice: undefined,
        hostStatusChoice: undefined,
        optionsAnswerPresent: false,
        sessionNeverStarted: undefined,
        reread: () => {}
      })
    )

    expect(result.current?.choice).toBe('beyond')
    expect(result.current?.loading).toBeUndefined()
  })

  it('stays in a neutral loading state when uncached and hydrating, then shows the authoritative account', () => {
    const { result, rerender } = renderHook(
      (props: { hostStatusChoice?: string; optionsAnswerPresent?: boolean }) =>
        useStructuredChatAccount({
          agent: 'claude',
          sessionId: 'bot-brand-new-uncached',
          target: VPS_TARGET,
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

    // When hydrating with control.loading=true, the composer pill must not render the host default ("ProOps").
    render(
      <NativeChatAgentSwitchMenuView
        control={result.current!}
        agentSwitch={{
          agent: 'claude',
          agents: ['claude'],
          busy: false,
          switchTo: async () => 'switched'
        }}
        variant="pill"
        accounts={
          // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: partial test fixture, only these fields are read
          {
            claude: {
              activeAccountId: 'proops',
              accounts: [
                { id: 'proops', email: 'proops@example.com', nickname: 'ProOps' },
                { id: 'beyond', email: 'beyond@example.com', nickname: 'Beyond' }
              ]
            },
            codex: { activeAccountId: null, accounts: [] }
          } as never
        }
        usage={null}
        autoContinueAt={null}
      />
    )
    expect(screen.queryByText('ProOps')).toBeNull()
    expect(screen.getByRole('button', { name: /Loading/i }).getAttribute('aria-busy')).toBe('true')

    rerender({ hostStatusChoice: 'beyond' })
    expect(result.current?.loading).toBeUndefined()
    expect(result.current?.choice).toBe('beyond')
  })
})
