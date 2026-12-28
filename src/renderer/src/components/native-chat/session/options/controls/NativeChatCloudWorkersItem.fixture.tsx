import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { defineFixture } from '../../../../../component-fixtures/component-fixture'
import { NativeChatCloudWorkersItem } from './NativeChatCloudWorkersItem'

function OpenMenu({ chosen }: { chosen: 'on' | 'off' }): React.JSX.Element {
  return (
    <div className="min-h-[150px] bg-chat-pane p-4">
      <DropdownMenu open>
        <DropdownMenuTrigger>Local</DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72">
          <NativeChatCloudWorkersItem
            target={{ kind: 'local' }}
            sessionId="fixture-cloud-workers"
            agentLabel="Claude"
            on={chosen === 'on'}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export const on = defineFixture({ width: 420, render: () => <OpenMenu chosen="on" /> })
export const off = defineFixture({ width: 420, render: () => <OpenMenu chosen="off" /> })
