import { describe, expect, it, vi } from 'vitest'

const call = vi.hoisted(() => vi.fn())
vi.mock('./structured-agent-session-call', () => ({ callStructuredAgentSession: call }))

import { switchStructuredAgentSessionAgent } from './structured-agent-session-switch-agent'

const refusal = (reason: string) => ({
  ok: false,
  refusal: { code: 'agent_session_operation_invalid', message: 'x', details: { reason } }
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

  it('leaves other refusals as a plain failure', async () => {
    call.mockResolvedValueOnce(refusal('optionRejected'))
    const outcome = await switchStructuredAgentSessionAgent({ kind: 'local' }, 's', 1, {
      agent: 'claude',
      accountChoice: 'beyond'
    })
    expect(outcome.kind).toBe('failed')
    expect(outcome).not.toHaveProperty('turnRunning')
  })
})
