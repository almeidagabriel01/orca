import { describe, expect, it, vi } from 'vitest'

const observeLaunch = vi.hoisted(() => vi.fn())
const resolveEnv = vi.hoisted(() => vi.fn(async () => ({ HOME: '/tmp/home' })))
const credentialPresence = vi.hoisted(() => vi.fn())

vi.mock('../../../agent-session/launch/structured-agent-launch-support', () => ({
  observeStructuredAgentLaunch: observeLaunch,
  resolveHostStructuredAgentLaunchEnvironment: resolveEnv
}))
vi.mock('../../../../antigravity/login/agy-credential-presence', () => ({
  agyCredentialPresence: credentialPresence
}))

import { checkSwitchAgentReadiness } from './structured-agent-session-switch-readiness'

const runtime: Parameters<typeof checkSwitchAgentReadiness>[0] = {
  parts: {
    host: {
      requireStore: () => ({
        getSettings: () => ({
          agentDefaultEnv: {},
          nativeChatInheritShellEnvironment: true,
          nativeChatShellEnvironmentVariables: [],
          httpProxyUrl: '',
          httpProxyBypassRules: '',
          agentLaunchDefaults: {}
        })
      })
    },
    commands: { resolveRuntimeFileTarget: async () => ({ worktree: { path: '/tmp/ws' } }) }
  }
}

const hostWithProvider = (provider: string): Parameters<typeof checkSwitchAgentReadiness>[1] => ({
  deps: {
    store: {
      getRecord: () => ({
        provider,
        location: {
          workspaceId: 'ws-1',
          workspaceKind: 'folder',
          wslDistro: null,
          executionHostId: 'local'
        }
      })
    }
  }
})

const paramsFor = (agent: string): Parameters<typeof checkSwitchAgentReadiness>[2] => ({
  envelope: {
    sessionId: 's1',
    clientOperationId: 'op1',
    expectedRuntimeFence: 1,
    payloadFingerprint: 'fp'
  },
  target: { agent }
})

describe('checkSwitchAgentReadiness', () => {
  it('skips readiness checks for same-agent account switches', async () => {
    observeLaunch.mockReset()
    const result = await checkSwitchAgentReadiness(
      runtime,
      hostWithProvider('claude'),
      paramsFor('claude')
    )
    expect(result).toBeNull()
    expect(observeLaunch).not.toHaveBeenCalled()
  })

  it('refuses with cliMissing when the target binary is missing', async () => {
    observeLaunch.mockResolvedValueOnce({ status: 'missing', version: null })
    const result = await checkSwitchAgentReadiness(
      runtime,
      hostWithProvider('claude'),
      paramsFor('antigravity')
    )
    expect(result).toMatchObject({
      ok: false,
      refusal: {
        code: 'agent_session_operation_invalid',
        details: { reason: 'cliMissing' }
      }
    })
  })

  it('refuses with agentInstallation when the target binary is too old', async () => {
    observeLaunch.mockResolvedValueOnce({
      status: 'tooOld',
      version: '1.3.0',
      minimumVersion: '1.5.0'
    })
    const result = await checkSwitchAgentReadiness(
      runtime,
      hostWithProvider('claude'),
      paramsFor('antigravity')
    )
    expect(result).toMatchObject({
      ok: false,
      refusal: {
        code: 'agent_session_operation_invalid',
        details: {
          reason: 'providerStartFailed',
          agentInstallation: {
            agent: 'antigravity',
            installedVersion: '1.3.0',
            minimumVersion: '1.5.0'
          }
        }
      }
    })
  })

  it('refuses with notSignedIn when agy has no login on the host', async () => {
    observeLaunch.mockResolvedValueOnce({ status: 'ready', version: '1.5.21' })
    credentialPresence.mockResolvedValueOnce('absent')
    const result = await checkSwitchAgentReadiness(
      runtime,
      hostWithProvider('claude'),
      paramsFor('antigravity')
    )
    expect(result).toMatchObject({
      ok: false,
      refusal: {
        code: 'agent_session_operation_invalid',
        details: { reason: 'notSignedIn', account: 'system' }
      }
    })
  })

  it('refuses with a clear keyring message when the host keyring is locked', async () => {
    observeLaunch.mockResolvedValueOnce({ status: 'ready', version: '1.5.21' })
    credentialPresence.mockResolvedValueOnce('locked')
    const result = await checkSwitchAgentReadiness(
      runtime,
      hostWithProvider('claude'),
      paramsFor('antigravity')
    )
    expect(result).toMatchObject({
      ok: false,
      refusal: {
        code: 'agent_session_operation_invalid',
        details: { reason: 'optionRejected' }
      }
    })
    if (result && !result.ok) {
      expect(result.refusal.message).toContain('keyring is locked')
    }
  })

  it('allows switching to Antigravity when agy is installed and signed in', async () => {
    observeLaunch.mockResolvedValueOnce({ status: 'ready', version: '1.5.21' })
    credentialPresence.mockResolvedValueOnce('present')
    const result = await checkSwitchAgentReadiness(
      runtime,
      hostWithProvider('claude'),
      paramsFor('antigravity')
    )
    expect(result).toBeNull()
  })
})
