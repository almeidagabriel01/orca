import { toast } from 'sonner'
import { cloudMissesFiles } from '#shared/agent-launch/cloud/cloud-local-files'
import type { ComposerChoices } from '@/hooks/composer-state/composer-choices'
import { translate } from '@/i18n/i18n'

/** A start page keeps Run, but the script or policy may have changed since. */
export function choicesAskingRunAgain<T extends Partial<ComposerChoices>>(
  choices: T | undefined
): T | undefined {
  return (
    choices && {
      ...choices,
      ...(choices.setupDecision === 'run' ? { setupDecision: undefined } : {}),
      ...(choices.cloudSetupDecision === 'run' ? { cloudSetupDecision: undefined } : {})
    }
  )
}

/** Says why, and returns true, when the task needs files only this computer has. */
export function refuseCloudFiles(prompt: string, images: readonly unknown[] | undefined): boolean {
  if (!cloudMissesFiles('claude-cloud', prompt, Boolean(images?.length))) {
    return false
  }
  toast.error(
    translate(
      'cloudRunStart.noFiles',
      'Cloud chats can’t open files or images from this computer yet. Remove them, then send again.'
    )
  )
  return true
}
