import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { CloudStartNotice } from './CloudStartNotice'
import type { CloudStartCheckState } from './use-cloud-start-check'

/** Under the agent field of a cloud run: what stops it, whose account it runs on, and how. */
export function CloudRunDetails({
  check,
  computer,
  onProjectSettings
}: {
  check: CloudStartCheckState
  computer: string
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
      {check.error ? (
        <p role="alert" className="wrap-anywhere text-xs text-destructive">
          {check.error}
        </p>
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
