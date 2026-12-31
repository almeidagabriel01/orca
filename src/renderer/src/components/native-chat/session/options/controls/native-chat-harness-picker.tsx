import { useRef } from 'react'
import {
  AgentLaunchPickerDropdown,
  type AgentLaunchPickerDropdownProps
} from '../../../../agent/AgentLaunchPickerDropdown'
import type { NativeChatComposerAccount } from '../../../composer/controls/use-native-chat-composer-account'
import { ChatSwitcherMenu } from './switcher-menu/ChatSwitcherMenu'

/** The two-panel menu takes the picker's props whole, so both follow the same pick rules. */
export function HarnessPicker({
  account,
  onNotePick,
  ...picker
}: AgentLaunchPickerDropdownProps & {
  account?: NativeChatComposerAccount
  onNotePick: () => void
}): React.JSX.Element {
  return account ? (
    <ChatSwitcherMenu {...picker} account={account} onNotePick={onNotePick} />
  ) : (
    <AgentLaunchPickerDropdown {...picker} />
  )
}

// The picker closes only once the pick it took is saved, so a refused one stays in view.
export function useCloseAfterSwitch(onClose: () => void) {
  const lastSwitch = useRef(Promise.resolve(true))
  const close = () => {
    const last = lastSwitch.current
    void last.then((saved) => {
      if (saved) {
        onClose()
      } else if (lastSwitch.current === last) {
        // A refused pick keeps the picker open once, not for good.
        lastSwitch.current = Promise.resolve(true)
      }
    })
  }
  const track = (pick: Promise<boolean>) => {
    lastSwitch.current = pick
  }
  return { close, track }
}
