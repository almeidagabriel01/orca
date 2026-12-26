import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../profiles/routing/claude-profile-installed-router', () => ({
  getClaudeProfileRouter: () => ({
    savedAccount: (id: string) =>
      id === 'borage' ? { id, managedAuthRuntime: 'host' } : undefined,
    accountLogin: () => ({}),
    coveredBySystemDefault: () => false
  })
}))

import {
  installChatAccountSpentReader,
  projectClaudeAccountChoice
} from './claude-chat-account-choice'

const pinned = (claude: string) => ({ agentLaunchDefaults: { agentAccounts: { claude } } })

describe('project Claude default at its usage limit', () => {
  afterEach(() => installChatAccountSpentReader(undefined))

  it('keeps a pinned default that still has usage', () => {
    installChatAccountSpentReader(() => false)
    expect(projectClaudeAccountChoice(pinned('system'))).toBe('system')
    expect(projectClaudeAccountChoice(pinned('borage'))).toBe('borage')
  })

  it('gives new chats and workers to the host selection when the pinned System default is spent', () => {
    installChatAccountSpentReader((_agent, usageId) => usageId === 'claude-system-default')
    expect(projectClaudeAccountChoice(pinned('system'))).toBeUndefined()
    expect(projectClaudeAccountChoice(pinned('borage'))).toBe('borage')
  })

  it('reads a saved account by its own id', () => {
    installChatAccountSpentReader((_agent, usageId) => usageId === 'borage')
    expect(projectClaudeAccountChoice(pinned('borage'))).toBeUndefined()
  })
})
