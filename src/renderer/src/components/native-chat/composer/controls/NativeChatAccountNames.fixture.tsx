import { defineFixture } from '../../../../component-fixtures/component-fixture'
import {
  namedClaudeAccounts,
  namedCodexAccounts
} from '../../../../component-fixtures/fixture-account-names'
import { NativeChatAccountMenuView } from './NativeChatAccountMenu'
import type {
  NativeChatAccountControl,
  NativeChatAccountSwitch
} from '../../session/options/structured/use-structured-chat-account'

const accountSwitch: NativeChatAccountSwitch = {
  agent: 'claude',
  busy: false,
  switchTo: async () => 'switched'
}
const control: NativeChatAccountControl = {
  target: { kind: 'local' },
  choice: undefined,
  accountSwitch
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** The chat follows the computer's default (badged); another account is one pick away. */
export const pickerOpen = defineFixture({
  width: 420,
  render: () => (
    <div className="native-chat-appearance flex h-96 items-end bg-background p-4 text-chat-foreground">
      <NativeChatAccountMenuView
        control={control}
        accountSwitch={accountSwitch}
        variant="pill"
        accounts={{ claude: namedClaudeAccounts, codex: namedCodexAccounts, rateLimits: null }}
        usage={null}
        autoContinueAt={null}
      />
    </div>
  ),
  interact: async (frame) => {
    frame
      .querySelector('button')
      ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
    await wait(50)
  }
})
