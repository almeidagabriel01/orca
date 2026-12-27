import React from 'react'
import { CircleAlert, Upload } from 'lucide-react'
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

/** Asked before the first copy of a project leaves this computer. Closing it answers nothing. */
export function CloudCopyQuestionDialog({
  open,
  project,
  computer,
  onAnswer,
  onDismiss
}: {
  open: boolean
  project: string
  computer: string
  onAnswer: (value: 'allowed' | 'denied') => void
  onDismiss: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const names = { project, computer }
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onDismiss())}>
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>
            {t('cloudRunStart.copyTitle', 'Send a copy of {{project}} to Anthropic?', names)}
          </DialogTitle>
          <DialogDescription className="text-foreground">
            {t(
              'cloudRunStart.copyBody',
              'This project can’t start from GitHub in the cloud, so Claude Code uploads it from {{computer}}.',
              names
            )}
          </DialogDescription>
        </DialogHeader>
        <ul className="space-y-2 text-xs text-muted-foreground">
          <li className="flex gap-2">
            <Upload aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            {t(
              'cloudRunStart.copySent',
              'Sent: the history of every branch, unpushed commits, and uncommitted changes to tracked files. Up to 100 MB.'
            )}
          </li>
          <li className="flex gap-2">
            <CircleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            {t(
              'cloudRunStart.copySecrets',
              'Secrets already committed go too. Changed files with secret-like names stay here.'
            )}
          </li>
        </ul>
        <p className="text-xs text-muted-foreground">
          {t(
            'cloudRunStart.copyRemembered',
            'Orca remembers this for {{project}}, for you and your bots. Change it in the project’s settings.',
            names
          )}
        </p>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onAnswer('denied')}>
            {t('cloudRunStart.dontSend', 'Don’t send')}
          </Button>
          <Button type="button" onClick={() => onAnswer('allowed')}>
            {t('cloudRunStart.sendCopy', 'Send a copy')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
