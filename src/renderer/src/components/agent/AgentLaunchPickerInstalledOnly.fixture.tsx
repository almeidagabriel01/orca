import { Terminal } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { AgentLaunchPickerMenu } from './AgentLaunchPickerMenu'
import type { NewTabAgentMenuModel } from './launch-menu/new-tab-agent-menu-model'
import type { AgentPickerEntry } from '../../../../shared/agent-launch/picker/agent-launch-picker'
import type { PickerAccount } from './launch-menu/new-tab-account-rows'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'

const settle = () => new Promise((resolve) => setTimeout(resolve, 200))

function entry(agent: TuiAgent, label: string, setup = false): AgentPickerEntry {
  return {
    agent,
    label,
    rows: [setup ? { kind: 'chat', agent, setup: true } : { kind: 'cli', agent, chat: true }],
    surfaces: setup ? ['chat'] : ['chat', 'terminal'],
    defaultSurface: setup ? 'chat' : 'terminal',
    terminal: {},
    structured: {},
    catalog: { origin: 'unknown' },
    catalogRead: 'settled'
  }
}

const WITH_SETUP = [
  entry('claude', 'Claude'),
  entry('codex', 'Codex'),
  entry('antigravity', 'Antigravity', true)
]

const MODEL: NewTabAgentMenuModel = {
  state: 'settled',
  rows: WITH_SETUP.flatMap((row) => row.rows),
  detection: {
    detectedIds: WITH_SETUP.map((row) => row.agent),
    isLoading: false,
    isRefreshing: false,
    detectionFailed: false,
    needsServerUpdate: false,
    refresh: async () => WITH_SETUP.map((row) => row.agent)
  }
}

const OWNER = { kind: 'local' } as const
const ACCOUNTS: PickerAccount[] = [
  { agent: 'claude', id: 'system', label: 'Main login', owner: OWNER },
  { agent: 'claude', id: 'work', label: 'work@example.com', owner: OWNER },
  { agent: 'antigravity', id: 'main', label: 'main@example.com', owner: OWNER },
  {
    agent: 'antigravity',
    id: 'saved',
    label: 'saved@example.com',
    owner: OWNER,
    agySelect: 'saved'
  }
]

/** The + menu with installing agents collapsed behind "Show all agents". */
function CollapsedNewTabMenu({
  accounts,
  entries = WITH_SETUP
}: {
  accounts?: readonly PickerAccount[]
  entries?: AgentPickerEntry[]
}): React.JSX.Element {
  return (
    <div className="min-h-[520px] bg-background p-4">
      <DropdownMenu open modal={false}>
        <DropdownMenuTrigger className="sr-only">+</DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72">
          <AgentLaunchPickerMenu
            model={MODEL}
            entries={entries}
            hideSearch
            collapseUnready
            accounts={accounts}
            runLaunch={() => true}
          />
          <div className="flex items-center gap-2 px-2 py-1.5 text-sm">
            <Terminal className="size-4" />
            Terminal
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/** The + menu lists the agents that run here; installing ones wait behind "Show all agents". */
export const newTabInstalledOnly = defineFixture({
  width: 320,
  render: () => <CollapsedNewTabMenu />
})

export const newTabShowAllAgents = defineFixture({
  width: 320,
  render: () => <CollapsedNewTabMenu />,
  interact: async () => {
    ;[...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      .find((item) => item.textContent?.includes('Show all agents'))
      ?.click()
    await settle()
  }
})

/** Signed-in accounts repeat their agent's row: Claude (two logins) and Antigravity (main + saved). */
export const newTabAccountRows = defineFixture({
  width: 360,
  render: () => (
    <CollapsedNewTabMenu
      accounts={ACCOUNTS}
      entries={[
        entry('claude', 'Claude'),
        entry('codex', 'Codex'),
        entry('antigravity', 'Antigravity')
      ]}
    />
  )
})

/** 9router is its own row under Claude (chat or terminal) and under Codex (terminal). */
export const newTabNineRouterRows = defineFixture({
  width: 360,
  render: () => (
    <CollapsedNewTabMenu
      accounts={[
        { agent: 'claude', id: '9router', label: '9router', owner: OWNER },
        { agent: 'codex', id: '9router', label: '9router Codex', owner: OWNER }
      ]}
      entries={[entry('claude', 'Claude'), entry('codex', 'Codex')]}
    />
  )
})
