import { describe, expect, it, vi } from 'vitest'

const call = vi.hoisted(() => vi.fn())
vi.mock('./structured-agent-session-call', () => ({ callStructuredAgentSession: call }))

import { switchStructuredAgentSessionAgent } from './structured-agent-session-switch-agent'

const refusal = (reason: string, message = 'x', extra: Record<string, unknown> = {}) => ({
  ok: false,
  refusal: {
    code: 'agent_session_operation_invalid',
    message,
    details: { reason, ...extra }
  }
})

describe('switchStructuredAgentSessionAgent', () => {
  it('says a refusal came only from a running turn, so the menu can offer Stop and switch', async () => {
    call.mockResolvedValueOnce(refusal('turnActive'))
    const outcome = await switchStructuredAgentSessionAgent({ kind: 'local' }, 's', 1, {
      agent: 'claude',
      accountChoice: 'beyond'
    })
    expect(outcome).toMatchObject({ kind: 'failed', turnRunning: true })
  })

  it('shows the host reason for optionRejected instead of the generic setting notice', async () => {
    call.mockResolvedValueOnce(
      refusal(
        'optionRejected',
        "The host keyring is locked, so Orca can't verify Antigravity's sign-in."
      )
    )
    const outcome = await switchStructuredAgentSessionAgent({ kind: 'local' }, 's', 1, {
      agent: 'antigravity'
    })
    expect(outcome).toEqual({
      kind: 'failed',
      text: "The host keyring is locked, so Orca can't verify Antigravity's sign-in."
    })
  })

  it('shows the real cause and next step for missing CLI, signed-out host, and outdated CLI', async () => {
    call.mockResolvedValueOnce(refusal('cliMissing', 'Antigravity is not installed'))
    const missing = await switchStructuredAgentSessionAgent({ kind: 'local' }, 's', 1, {
      agent: 'antigravity'
    })
    expect(missing.kind).toBe('failed')
    if (missing.kind === 'failed') {
      expect(missing.text).toContain('Antigravity')
      expect(missing.text).not.toContain("didn't accept this setting")
    }

    call.mockResolvedValueOnce(
      refusal('notSignedIn', 'Antigravity is not signed in', { account: 'system' })
    )
    const signedOut = await switchStructuredAgentSessionAgent({ kind: 'local' }, 's', 1, {
      agent: 'antigravity'
    })
    expect(signedOut.kind).toBe('failed')
    if (signedOut.kind === 'failed') {
      expect(signedOut.text).toContain('Antigravity')
      expect(signedOut.text).not.toContain("didn't accept this setting")
    }

    call.mockResolvedValueOnce(
      refusal('providerStartFailed', 'Antigravity is too old', {
        agentInstallation: {
          agent: 'antigravity',
          installedVersion: '1.3.0',
          minimumVersion: '1.5.0'
        }
      })
    )
    const tooOld = await switchStructuredAgentSessionAgent({ kind: 'local' }, 's', 1, {
      agent: 'antigravity'
    })
    expect(tooOld.kind).toBe('failed')
    if (tooOld.kind === 'failed') {
      expect(tooOld.text).toContain('1.3.0')
      expect(tooOld.text).toContain('1.5.0')
      expect(tooOld.text).not.toContain("didn't accept this setting")
    }
  })
})
