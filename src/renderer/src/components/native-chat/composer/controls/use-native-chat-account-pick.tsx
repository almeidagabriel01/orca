import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import type { NativeChatAccountSwitch } from '../../session/options/structured/use-structured-chat-account'
import type { SwitchRow } from './native-chat-agent-switch-rows'
import { switchToRow } from './native-chat-antigravity-select'

type Move = { row: SwitchRow; accountSwitch: NativeChatAccountSwitch }

/** Moves a chat to a picked account, asking first when that stops a running turn. Its dialog renders
 *  outside the menu, which closes under it. */
export function useNativeChatAccountPick(
  onSelectAntigravity: ((accountId: string) => Promise<boolean>) | undefined
): {
  /** `value` is the row in use. True when the pick waits on the dialog. */
  pick: (move: Move & { value: string }) => boolean
  switching: boolean
  dialog: ReactNode
} {
  const t = useTranslate()
  const [confirming, setConfirming] = useState<Move | null>(null)
  // The host refused because a turn is running, which this client hadn't seen yet.
  const [refused, setRefused] = useState(false)
  const [switching, setSwitching] = useState(false)
  const run = (move: Move, stopRunning: boolean): Promise<void> => {
    setSwitching(true)
    return switchToRow(move.row, stopRunning, move.accountSwitch, onSelectAntigravity)
      .then((outcome) => {
        if (outcome === 'turnRunning') {
          setRefused(true)
          setConfirming(move)
        }
      })
      .finally(() => setSwitching(false))
  }
  const target = confirming?.row.destination ?? ''
  return {
    pick: ({ value, ...move }) => {
      if (move.row.value === value || move.row.disabled || switching) {
        return false
      }
      if (move.accountSwitch.busy) {
        setRefused(false)
        setConfirming(move)
        return true
      }
      void run(move, false)
      return false
    },
    switching,
    dialog: (
      <Dialog open={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>
              {t('components.native-chat.agentSwitch.stopAndSwitch', 'Stop and switch')}
            </DialogTitle>
            <DialogDescription>
              {refused
                ? t(
                    'components.native-chat.agentSwitch.refusedTurnRunning',
                    "The agent is still responding, so the chat wasn't switched. Stop the turn and continue on {{target}}?",
                    { target }
                  )
                : t(
                    'components.native-chat.agentSwitch.stopAndSwitchBody',
                    'This stops the current turn and continues the chat on {{target}}.',
                    { target }
                  )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setConfirming(null)}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              size="sm"
              disabled={switching}
              onClick={() => {
                setConfirming(null)
                if (confirming) {
                  void run(confirming, true)
                }
              }}
            >
              {t('components.native-chat.agentSwitch.stopAndSwitch', 'Stop and switch')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )
  }
}
