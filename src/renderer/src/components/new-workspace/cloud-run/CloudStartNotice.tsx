import React from 'react'
import { CircleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
import { cn } from '@/lib/class-names'
import type { CloudStartProblem } from '../../../../../shared/agent-launch/cloud/cloud-run-contract'

/** Problems that stop the start; the others let the person go on. */
export function cloudStartBlocks(problem: CloudStartProblem): boolean {
  return problem.code !== 'cloud_commits_not_pushed' && problem.code !== 'cloud_copy_needs_owner'
}

/** What stands between a person and a cloud start, as the create screen says it. The copy question
 *  has a dialog of its own. */
export function CloudStartNotice({
  problem,
  computer,
  onCheckAgain,
  onProjectSettings
}: {
  problem: CloudStartProblem
  /** The computer that talks to the cloud. */
  computer: string
  onCheckAgain: () => void
  onProjectSettings: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  if (problem.code === 'cloud_copy_needs_owner') {
    return null
  }
  let title: string
  let body: string
  let actions: React.ReactNode = null
  if (problem.code === 'cloud_origin_mismatch') {
    title = t('cloudRunStart.originTitle', 'Cloud can’t start from this repository')
    body = t(
      'cloudRunStart.originBody',
      'Claude Cloud only reads the remote named origin. This branch comes from {{remote}}, so Cloud would start from another repository. Use a clone whose origin is your repository.',
      { remote: problem.remote }
    )
  } else if (problem.code === 'cloud_commits_not_pushed') {
    title =
      problem.commits === 0
        ? t('cloudRunStart.uncommittedTitle', 'Uncommitted changes aren’t on GitHub')
        : problem.commits === 1
          ? t('cloudRunStart.unpushedTitleOne', '1 commit isn’t on GitHub')
          : t('cloudRunStart.unpushedTitle', '{{count}} commits aren’t on GitHub', {
              count: problem.commits
            })
    body = t(
      'cloudRunStart.unpushedBody',
      'Cloud starts from {{commit}}, the last commit on GitHub. It won’t see these commits or uncommitted changes. To include them, push the branch first.',
      { commit: problem.startCommit.slice(0, 7) }
    )
    actions = (
      <Button type="button" variant="outline" size="sm" onClick={onCheckAgain}>
        {t('cloudRunStart.checkAgain', 'Check again')}
      </Button>
    )
  } else {
    const account = { account: problem.account, computer }
    title =
      problem.code === 'cloud_account_changed'
        ? t('cloudRunStart.accountChangedTitle', '{{account}} changed on {{computer}}', account)
        : t(
            'cloudRunStart.notConnectedTitle',
            '{{account}} isn’t connected on {{computer}}',
            account
          )
    body = t(
      'cloudRunStart.notConnectedBody',
      'This project runs on {{account}}. Nothing was created, and Orca won’t use another account.',
      account
    )
    actions = (
      <>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            appStoreActions.openSettingsTarget({
              pane: 'accounts',
              repoId: null,
              sectionId: 'accounts-claude'
            })
            appStoreActions.openSettingsPage()
            appStoreActions.closeModal()
          }}
        >
          {t('cloudRunStart.signIn', 'Sign in')}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onProjectSettings}>
          {t('cloudRunStart.projectSettings', 'Project settings')}
        </Button>
      </>
    )
  }
  return (
    <div role="status" className="flex gap-2 rounded-md border border-border/70 px-3 py-2.5">
      <CircleAlert
        aria-hidden
        className={cn(
          'mt-0.5 size-3.5 shrink-0',
          cloudStartBlocks(problem) ? 'text-destructive' : 'text-muted-foreground'
        )}
      />
      <div className="min-w-0 space-y-1.5">
        <div className="text-xs font-medium text-foreground">{title}</div>
        <p className="wrap-anywhere text-xs text-muted-foreground">{body}</p>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
    </div>
  )
}
