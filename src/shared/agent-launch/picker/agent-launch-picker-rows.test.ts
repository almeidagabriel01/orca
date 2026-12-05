import { describe, expect, it } from 'vitest'
import { orderAgentLaunchPickerAgents } from './agent-launch-picker-rows'

describe('orderAgentLaunchPickerAgents', () => {
  it('lists 9router and 9router Codex as agents of their own, after the stock ones', () => {
    expect(
      orderAgentLaunchPickerAgents(null, ['nine-router-codex', 'codex', 'nine-router', 'claude'])
    ).toEqual(['claude', 'codex', 'nine-router', 'nine-router-codex'])
  })
})
