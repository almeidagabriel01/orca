import { expect, it } from 'vitest'
import { AGENT_PERMISSION_CHOICES, agentPermissionArgs } from './tui-agent-permission-choice'

it.each([
  ['nine-router', 'claude'],
  ['nine-router-codex', 'codex']
] as const)('gives %s the launch arguments of %s for every permission choice', (router, stock) => {
  for (const choice of AGENT_PERMISSION_CHOICES) {
    expect(agentPermissionArgs(router, choice)).toBe(agentPermissionArgs(stock, choice))
  }
  expect(agentPermissionArgs(router, 'full-access')).not.toBe('')
})
