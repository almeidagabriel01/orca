import { describe, expect, it } from 'vitest'
import { structuredAgentSessionOptionStamp } from './structured-agent-session-option-state'

describe('structuredAgentSessionOptionStamp', () => {
  it('moves when the host switches the chat to another account, so the composer re-reads it', () => {
    expect(structuredAgentSessionOptionStamp({ model: 'opus' })).not.toBe(
      structuredAgentSessionOptionStamp({ model: 'opus', accountChoice: 'beyond' })
    )
  })
})
