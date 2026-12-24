import { expect, it } from 'vitest'
import { withoutFullAccessCommand } from './agent-full-access-args'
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

it.each([
  ['nine-router', 'claude --permission-mode bypassPermissions', 'claude'],
  ['nine-router-codex', 'codex --yolo', 'codex'],
  ['nine-router-codex', 'codex -c sandbox_mode=danger-full-access', 'codex']
] as const)('cuts the full access spelling from %s: %s', (router, command, allowed) => {
  expect(withoutFullAccessCommand(router, command, 'posix')).toBe(allowed)
})

it('makes a resumed 9router Codex ask, as stock Codex does', () => {
  const asked = withoutFullAccessCommand('nine-router-codex', 'codex resume abc', 'posix')
  expect(asked).toBe(withoutFullAccessCommand('codex', 'codex resume abc', 'posix'))
  expect(asked).not.toBe('codex resume abc')
})
