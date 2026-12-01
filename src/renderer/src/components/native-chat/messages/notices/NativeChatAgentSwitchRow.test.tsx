import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { NativeChatAgentSwitchRow } from './NativeChatAgentSwitchRow'

const PROVIDERS = ['claude', 'codex', 'antigravity'] as const
const PAIRS = PROVIDERS.flatMap((from) =>
  PROVIDERS.filter((to) => to !== from).map((to) => [from, to] as const)
)

it.each(PAIRS)('the %s to %s rule hides what the new agent was handed', (from, to) => {
  const html = renderToStaticMarkup(
    <NativeChatAgentSwitchRow
      mark={{
        kind: 'agent',
        fromAgent: from,
        toAgent: to,
        toAccountLabel: 'Work',
        handoff: { excerpt: 'raw transcript', transcriptPath: '/tmp/handoff.txt' }
      }}
    />
  )
  expect(html).toContain('Continued with')
  expect(html).not.toContain('raw transcript')
  expect(html).not.toContain('/tmp/handoff.txt')
})
