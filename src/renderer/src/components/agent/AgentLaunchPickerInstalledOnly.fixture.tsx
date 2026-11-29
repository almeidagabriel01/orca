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

/** The + menu with installing agents collapsed behind "Show all agents". */
function CollapsedNewTabMenu(): React.JSX.Element {
  return (
    <div className="min-h-[520px] bg-background p-4">
      <DropdownMenu open modal={false}>
        <DropdownMenuTrigger className="sr-only">+</DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <AgentLaunchPickerMenu
            model={MODEL}
            entries={WITH_SETUP}
            hideSearch
            collapseUnready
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
