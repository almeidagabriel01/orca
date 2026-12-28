import React from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { CloudStartNotice } from './CloudStartNotice'
import type { CloudStartCheckState } from '@/hooks/cloud-run/use-cloud-start-check'

/** Under the agent field of a cloud run: what stops it, whose account it runs on, and how. */
export function CloudRunDetails({
  check,
  computer,
  unavailable,
  onProjectSettings
}: {
  check: CloudStartCheckState
  computer: string
  /** The host stopped offering the cloud after it was picked. */
  unavailable: boolean
  onProjectSettings: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const account = check.result?.account
  const names = { account: account?.label, computer }
  return (
    <div className="space-y-2">
      {check.result?.ok === false ? (
        <CloudStartNotice
          problem={check.result.problem}
          computer={computer}
          onCheckAgain={() => void check.check()}
          onProjectSettings={onProjectSettings}
        />
      ) : null}
      {unavailable ? (
        <p role="alert" className="text-xs text-destructive">
          {t('cloudRunStart.unavailable', 'Claude Cloud isn’t available on {{computer}} now.', {
            computer
          })}
        </p>
      ) : null}
      {check.error ? (
        <div role="alert" className="space-y-1.5">
          <p className="wrap-anywhere text-xs text-destructive">{check.error}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void check.check()}>
            {t('cloudRunStart.checkAgain', 'Check again')}
          </Button>
        </div>
      ) : null}
      {account ? (
        <p className="text-xs text-muted-foreground">
          {account.source === 'project'
            ? t(
                'cloudRunStart.accountProject',
                'Runs on {{account}}, the default of this project. The task stays on it until the end.',
                names
              )
            : account.source === 'active'
              ? t(
                  'cloudRunStart.accountActive',
                  'Runs on {{account}}, the active account on {{computer}}. The task stays on it until the end.',
                  names
                )
              : t(
                  'cloudRunStart.accountChosen',
                  'Runs on {{account}}, chosen for this task. The task stays on it until the end.',
                  names
                )}
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground">
        {t(
          'cloudRunStart.permissions',
          'Cloud runs without asking for permission. What it isn’t allowed to do is denied.'
        )}
      </p>
    </div>
  )
}
