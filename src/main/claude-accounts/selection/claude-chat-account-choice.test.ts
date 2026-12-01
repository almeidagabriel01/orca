import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../profiles/routing/claude-profile-installed-router', () => ({
  getClaudeProfileRouter: () => ({
    savedAccount: (id: string) =>
      id === 'beyond' ? { id, managedAuthRuntime: 'host' } : undefined,
    accountLogin: () => ({}),
    coveredBySystemDefault: () => false
  })
}))

import {
  installClaudeAccountSpentReader,
  projectClaudeAccountChoice
} from './claude-chat-account-choice'

const pinned = (claude: string) => ({ agentLaunchDefaults: { agentAccounts: { claude } } })

describe('project Claude default at its usage limit', () => {
  afterEach(() => installClaudeAccountSpentReader(undefined))

  it('keeps a pinned default that still has usage', () => {
    installClaudeAccountSpentReader(() => false)
    expect(projectClaudeAccountChoice(pinned('system'))).toBe('system')
    expect(projectClaudeAccountChoice(pinned('beyond'))).toBe('beyond')
  })

  it('gives new chats and workers to the host selection when the pinned System default is spent', () => {
    installClaudeAccountSpentReader((usageId) => usageId === 'claude-system-default')
    expect(projectClaudeAccountChoice(pinned('system'))).toBeUndefined()
    expect(projectClaudeAccountChoice(pinned('beyond'))).toBe('beyond')
  })

  it('reads a saved account by its own id', () => {
    installClaudeAccountSpentReader((usageId) => usageId === 'beyond')
    expect(projectClaudeAccountChoice(pinned('beyond'))).toBeUndefined()
  })
})
