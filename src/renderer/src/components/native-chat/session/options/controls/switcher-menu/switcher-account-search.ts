import {
  nativeChatModelSearchMatcher,
  nativeChatModelSearchText
} from '../../../../../../../../shared/native-chat/input/session-options/native-chat-model-search'
import type { SwitchRow } from '../../../../composer/controls/native-chat-agent-switch-rows'

/** Names more than one account goes by, which need their detail to be told apart. */
export function repeatedAccountNames(rows: readonly SwitchRow[]): ReadonlySet<string> {
  const seen = new Set<string>()
  return new Set(rows.map((row) => row.label).filter((name) => seen.has(name) || !seen.add(name)))
}

/** The accounts a search finds. An agent's name narrows it but never lists all its accounts alone. */
export function searchSwitcherAccounts<Agent extends { label: string }>(
  accounts: readonly { agent: Agent; row: SwitchRow }[],
  query: string
): { agent: Agent; row: SwitchRow }[] {
  const matches = nativeChatModelSearchMatcher(query)
  if (!matches) {
    return []
  }
  return accounts.filter(({ agent, row }) => {
    const own = [row.label, row.detail ?? '']
    return (
      matches(nativeChatModelSearchText(own)) ||
      (matches(nativeChatModelSearchText([agent.label, ...own])) &&
        !matches(nativeChatModelSearchText([agent.label])))
    )
  })
}
