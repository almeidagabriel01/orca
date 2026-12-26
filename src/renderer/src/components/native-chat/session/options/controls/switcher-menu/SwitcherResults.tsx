import { useRef, type ReactNode } from 'react'
import { Check, CornerDownLeft } from 'lucide-react'
import { CommandGroup, CommandItem, CommandList } from '@/components/ui/command'
import { useTranslate } from '@/i18n/use-translate'
import type { NativeChatComposerAccount } from '../../../../composer/controls/use-native-chat-composer-account'
import type { SwitchRow } from '../../../../composer/controls/native-chat-agent-switch-rows'
import { SwitcherUsageBar, SwitcherUsageValue } from './SwitcherAccountRow'
import { SwitcherAgentIcon } from './SwitcherAgentIcon'
import type { SwitcherAgent } from './SwitcherAgentsPanel'
import { repeatedAccountNames, searchSwitcherAccounts } from './switcher-account-search'

export type SwitcherResult = {
  key: string
  agent: string
  label: string
  detail?: string
  legacy?: boolean
  current?: boolean
  disabled?: boolean
  /** `close` when Enter picked it. */
  onPick: (close: boolean) => void
}

/** What the search finds, grouped by kind, each with its agent's logo. */
export function SwitcherResults({
  query,
  agents,
  models,
  accountAgents,
  account,
  disabled,
  notice,
  onPickAccount
}: {
  query: string
  agents: readonly SwitcherResult[]
  models: readonly SwitcherResult[]
  /** The agents whose accounts the search covers. */
  accountAgents: readonly SwitcherAgent[]
  account: NativeChatComposerAccount
  disabled?: boolean
  notice?: ReactNode
  onPickAccount: (agent: string, row: SwitchRow) => void
}): React.JSX.Element {
  const t = useTranslate()
  const clicked = useRef(false)
  const views = new Map(accountAgents.map(({ agent }) => [agent, account.view(agent)]))
  const accounts = searchSwitcherAccounts(
    accountAgents.flatMap((agent) =>
      (views.get(agent.agent)?.rows ?? []).map((row) => ({ agent, row }))
    ),
    query
  )
  const item = (result: SwitcherResult, trailing?: ReactNode) => (
    <CommandItem
      key={result.key}
      value={result.key}
      aria-current={result.current || undefined}
      disabled={disabled || result.disabled}
      className="group/result h-8 gap-2 rounded-lg px-2.5 py-0 data-[selected=true]:bg-foreground/9 data-[selected=true]:text-foreground"
      // Keep focus, and typing, in the search.
      onMouseDown={(event) => event.preventDefault()}
      onClickCapture={() => {
        clicked.current = true
      }}
      onSelect={() => {
        const close = !clicked.current
        clicked.current = false
        result.onPick(close)
      }}
    >
      <SwitcherAgentIcon agent={result.agent} size={14} />
      <span className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className="min-w-0 truncate">{result.label}</span>
        {result.detail ? (
          <span className="min-w-0 truncate text-xs text-muted-foreground">{result.detail}</span>
        ) : null}
      </span>
      {result.legacy ? (
        <span className="shrink-0 text-xs text-muted-foreground">
          {t('agentPicker.legacyTag', 'Legacy')}
        </span>
      ) : null}
      {trailing}
      {trailing ? null : result.current ? (
        <Check className="size-3.5" aria-hidden />
      ) : (
        <CornerDownLeft
          className="size-3 text-muted-foreground opacity-0 group-data-[selected=true]/result:opacity-100"
          aria-hidden
        />
      )}
    </CommandItem>
  )
  const group = (heading: string, rows: ReactNode[]) =>
    rows.length ? (
      <CommandGroup
        heading={heading}
        className="p-0 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:font-normal"
      >
        {rows}
      </CommandGroup>
    ) : null
  return (
    <CommandList className="max-h-none min-h-0 flex-1 p-1.5" aria-busy={account.switching}>
      {notice}
      {!notice && agents.length + models.length + accounts.length === 0 ? (
        <p role="status" className="px-3 py-6 text-center text-sm text-muted-foreground">
          {t('components.native-chat.switcherMenu.noResults', 'Nothing matches your search.')}
        </p>
      ) : null}
      {group(
        t('agentPicker.agents', 'Agents'),
        agents.map((result) => item(result))
      )}
      {group(
        t('components.native-chat.switcherMenu.models', 'Models'),
        models.map((result) => item(result))
      )}
      {group(
        t('components.native-chat.switcherMenu.accounts', 'Accounts'),
        accounts.map(({ agent, row }) => {
          const view = views.get(agent.agent)
          // A plain name says enough, unless another account shares it or the search found the detail.
          const detailed =
            repeatedAccountNames(view?.rows ?? []).has(row.label) ||
            !row.label.toLowerCase().includes(query.trim().toLowerCase())
          return item(
            {
              key: `account\u0000${row.value}`,
              agent: agent.agent,
              label: row.label,
              ...(detailed && row.detail ? { detail: row.detail } : {}),
              current: agent.agent === account.selectedAgent && row.value === view?.value,
              disabled: row.disabled || !view?.choosable || account.switching,
              onPick: () => onPickAccount(agent.agent, row)
            },
            row.usage ? (
              <span aria-label={row.usage.text} role="img" className="flex items-center gap-2">
                <SwitcherUsageBar usage={row.usage} className="w-18" />
                <span aria-hidden className="flex min-w-8 justify-end">
                  <SwitcherUsageValue usage={row.usage} />
                </span>
              </span>
            ) : undefined
          )
        })
      )}
    </CommandList>
  )
}
