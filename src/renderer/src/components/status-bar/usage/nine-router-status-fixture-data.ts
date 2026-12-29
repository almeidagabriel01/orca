// Invented 9router accounts and agents for the fixtures.
import type { NineRouterStatus } from '#shared/nine-router/nine-router-contract'

export function nineRouterStatusFixture(now: number): NineRouterStatus {
  const agent = (
    sessionId: string,
    model: string,
    effort: string | null,
    minutes: number
  ): NineRouterStatus['accounts'][number]['agents'][number] => ({
    sessionId,
    model,
    effort,
    since: new Date(now - minutes * 60_000).toISOString()
  })
  return {
    version: 1,
    autoModel: true,
    strategy: 'spread',
    accounts: [
      {
        id: 'personal',
        provider: 'claude',
        name: 'Personal',
        active: true,
        usage5h: 40,
        usage7d: 83,
        resets5h: new Date(now + 2 * 3_600_000).toISOString(),
        resets7d: new Date(now + 72 * 3_600_000).toISOString(),
        agents: [
          agent('plan', 'claude-opus-5-6', 'high', 12),
          agent('tests', 'claude-sonnet-5-6', 'medium', 3)
        ]
      },
      {
        id: 'acme',
        provider: 'claude',
        name: 'Acme Studio',
        active: true,
        usage5h: 12,
        usage7d: 22,
        resets5h: new Date(now + 2 * 3_600_000).toISOString(),
        resets7d: new Date(now + 72 * 3_600_000).toISOString(),
        agents: [
          agent('long', 'claude-sonnet-5-6', 'medium', 41),
          agent('elsewhere', 'claude-haiku-5-5', null, 1)
        ]
      },
      {
        id: 'northwind',
        provider: 'claude',
        name: 'Northwind',
        active: false,
        usage5h: 100,
        usage7d: 60,
        resets5h: new Date(now + 2 * 3_600_000).toISOString(),
        resets7d: new Date(now + 72 * 3_600_000).toISOString(),
        agents: []
      },
      {
        id: 'codex',
        provider: 'codex',
        name: 'Northwind Dev',
        active: true,
        usage5h: 57,
        usage7d: 41,
        resets5h: new Date(now + 2 * 3_600_000).toISOString(),
        resets7d: new Date(now + 72 * 3_600_000).toISOString(),
        agents: [agent('codex-fix', 'gpt-6.2-sol', 'high', 8)]
      },
      {
        id: 'agy',
        provider: 'antigravity',
        name: 'Home',
        active: true,
        usage5h: 18,
        usage7d: 30,
        resets5h: new Date(now + 2 * 3_600_000).toISOString(),
        resets7d: new Date(now + 72 * 3_600_000).toISOString(),
        agents: [agent('agy-docs', 'gemini-4-neon', null, 19)]
      }
    ]
  }
}
