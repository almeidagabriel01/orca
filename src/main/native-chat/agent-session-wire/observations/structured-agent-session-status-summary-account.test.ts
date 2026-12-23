import { claudeLaunchedAccount } from './claude-launched-account'
import { expect, it } from 'vitest'
import { agentSessionConversationView } from '../../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { agentSessionRecordFixture } from '../../../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import { projectStructuredAgentSessionStatusState } from '../../../../shared/agent-session/view/structured-agent-session-projection'
import {
  renamedStructuredStatusSummary,
  structuredAgentSessionStatusSummary
} from './structured-agent-session-status-summary'
import { savedStructuredAgentSessionStatus } from './structured-agent-session-saved-status'
import { structuredAgentSessionOptionStamp } from '../../../../shared/agent-session/options/reconciliation/structured-agent-session-option-state'

const summaryOf = (accountChoice: string | undefined, launchAccountChoice: string | undefined) => {
  const saved = agentSessionRecordFixture()
  const record = agentSessionConversationView(accountChoice ? { ...saved, accountChoice } : saved)
  return structuredAgentSessionStatusSummary({
    sessionId: record.sessionId,
    session: { params: { location: record.location, provider: record.provider } },
    lastActivityAt: 1,
    record,
    launchAccountChoice,
    state: projectStructuredAgentSessionStatusState([]),
    stopping: false,
    childWork: {},
    namingFailure: undefined,
    now: () => 1
  })
}

it("counts a chat without a saved account against the account it launches on, the project's default", () => {
  expect(summaryOf(undefined, 'beyond').accountChoice).toBe('beyond')
  expect(summaryOf('own', 'own').accountChoice).toBe('own')
  // A host without the launch read reports the record's own account.
  expect(summaryOf('own', undefined).accountChoice).toBe('own')
  expect(summaryOf(undefined, undefined).accountChoice).toBeUndefined()
})

it('reports the Claude account a chat launched on from the folder recorded at launch', () => {
  const launchedOn = (path: string, provider: 'claude' | 'codex' = 'claude') =>
    claudeLaunchedAccount({
      provider,
      launchedAccount: { fence: 2, accountHome: { variable: 'CLAUDE_CONFIG_DIR', path } }
    })
  expect(launchedOn('/home/me/.config/orca/claude-profiles/6867445c-d007/home')).toBe(
    '6867445c-d007'
  )
  expect(launchedOn('C:\\Users\\me\\AppData\\Roaming\\orca\\claude-profiles\\acct-1\\home')).toBe(
    'acct-1'
  )
  expect(launchedOn('/home/me/.claude')).toBe('system')
  expect(launchedOn('/home/me/.codex', 'codex')).toBeUndefined()
  expect(claudeLaunchedAccount(agentSessionConversationView(agentSessionRecordFixture()))).toBe(
    undefined
  )
})

it('preserves accountChoice in saved resting status and updates it on ProOps -> Beyond switches', () => {
  const saved = { ...agentSessionRecordFixture(), accountChoice: 'beyond' }
  const resting = savedStructuredAgentSessionStatus(agentSessionConversationView(saved))
  expect(resting.accountChoice).toBe('beyond')

  const before = summaryOf('proops', 'proops')
  const switchedRecord = agentSessionConversationView({
    ...agentSessionRecordFixture(),
    accountChoice: 'beyond'
  })
  const updated = renamedStructuredStatusSummary(
    before,
    {
      getConversation: () => switchedRecord,
      launchAccountChoice: (record) => record.accountChoice
    },
    switchedRecord.sessionId
  )
  expect(updated?.accountChoice).toBe('beyond')
  expect(structuredAgentSessionOptionStamp(updated ?? undefined)).not.toBe(
    structuredAgentSessionOptionStamp(before)
  )

  const clearedRecord = agentSessionConversationView(agentSessionRecordFixture())
  const cleared = renamedStructuredStatusSummary(
    updated!,
    {
      getConversation: () => clearedRecord,
      launchAccountChoice: () => undefined
    },
    clearedRecord.sessionId
  )
  expect(cleared?.accountChoice).toBeUndefined()
})
