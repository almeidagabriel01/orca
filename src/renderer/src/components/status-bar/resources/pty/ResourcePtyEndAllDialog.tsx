import React from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { DialogCancel } from '@/components/ui/dialog-parts'
import { useTranslate } from '@/i18n/use-translate'
import type { ResourcePtyEndAllConfirmation } from './ResourcePtyPanel'

/** Confirms ending every terminal; closing returns focus to the PTYs list in the popover. */
export function ResourcePtyEndAllDialog({
  confirmation,
  onClose,
  disabled,
  popoverRef
}: {
  confirmation: ResourcePtyEndAllConfirmation | null
  onClose: () => void
  disabled: boolean
  popoverRef: React.RefObject<HTMLDivElement | null>
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <Dialog
      open={confirmation !== null}
      onOpenChange={(next) => {
        if (!next) {
          onClose()
        }
      }}
    >
      <DialogContent
        size="confirm"
        initialFocus="cancel"
        className="z-[80]"
        overlayClassName="z-[80]"
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          popoverRef.current
            ?.querySelector<HTMLElement>('[data-resource-pty-body]')
            ?.focus({ preventScroll: true })
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {t('resourceManager.pty.endAllConfirmTitle', 'End all terminals?')}
          </DialogTitle>
          <DialogDescription>
            {!!confirmation?.runningCount && (
              <>
                {t(
                  'resourceManager.pty.endAllRunningCount',
                  '{{count}} sessions are running agents or other programs.',
                  {
                    count: confirmation.runningCount,
                    defaultValue_one: '{{count}} session is running an agent or another program.'
                  }
                )}{' '}
              </>
            )}
            {!!confirmation?.unverifiableCount && (
              <>
                {t(
                  'resourceManager.pty.endAllUnverifiableCount',
                  "Couldn't check for running work in {{count}} terminals.",
                  {
                    count: confirmation.unverifiableCount,
                    defaultValue_one: "Couldn't check for running work in {{count}} terminal."
                  }
                )}{' '}
              </>
            )}
            {t(
              'resourceManager.pty.endAllConfirmWarning',
              'Ending these terminals stops their processes and can lose unsaved work.'
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogCancel />
          <Button
            variant="destructive"
            size="sm"
            disabled={disabled}
            onClick={() => {
              if (confirmation) {
                onClose()
                confirmation.confirm()
              }
            }}
          >
            {t('resourceManager.pty.endAll', 'End all')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
