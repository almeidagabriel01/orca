import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import {
  cloudAccountName,
  requestCloudCopyConsent
} from '@/runtime/native-chat/requests/cloud-run-requests'
import { structuredAgentSessionTargetForHost } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { SearchableSetting } from '../section-layout/SearchableSetting'

/** The accounts allowed to send this project to the cloud as a copy, one row each. */
export function RepositoryCloudCopySection({
  repo,
  forceVisible = false
}: {
  repo: Repo
  forceVisible?: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const [saveFailed, setSaveFailed] = useState(false)
  const allowed = Object.entries(repo.cloudCopyConsent ?? {}).filter(
    ([, answer]) => answer === 'allowed'
  )
  if (allowed.length === 0) {
    return null
  }
  const title = t('cloudRunStart.settingTitle', 'Cloud copy')
  const description = t(
    'cloudRunStart.settingDescription',
    'These accounts may send a copy of this project to Anthropic for cloud runs. Turning one off blocks new runs that need a copy. A copy already sent stays with Anthropic.'
  )
  const turnOff = async (accountKey: string): Promise<void> => {
    setSaveFailed(false)
    const target = structuredAgentSessionTargetForHost(getRepoExecutionHostId(repo))
    try {
      if (!target) {
        throw new Error('No host to save on.')
      }
      await requestCloudCopyConsent(target, {
        repo: `id:${repo.id}`,
        accountKey,
        value: 'denied'
      })
    } catch {
      setSaveFailed(true)
    }
  }
  return (
    <SearchableSetting
      title={title}
      description={description}
      keywords={[repo.displayName, 'Claude Cloud']}
      className="space-y-3"
      forceVisible={forceVisible}
    >
      <div className="space-y-1">
        <div className="text-sm font-semibold">{title}</div>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      {allowed.map(([accountKey]) => (
        <div key={accountKey} className="flex items-center justify-between gap-3">
          <span className="min-w-0 truncate text-xs text-foreground">
            {cloudAccountName(accountKey) ?? t('cloudRunStart.settingAccount', 'Claude account')}
          </span>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => void turnOff(accountKey)}
          >
            {t('cloudRunStart.turnOff', 'Turn off')}
          </Button>
        </div>
      ))}
      {saveFailed ? (
        <p role="alert" className="text-xs text-destructive">
          {t('sessionHistory.settings.saveError', 'Could not save. Try again.')}
        </p>
      ) : null}
    </SearchableSetting>
  )
}
