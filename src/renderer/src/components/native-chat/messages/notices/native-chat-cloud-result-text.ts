import { getIntlLocale } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { CloudBringBackResult } from '#shared/agent-launch/cloud/cloud-run-contract'

type Refused = Extract<CloudBringBackResult, { kind: 'refused' }>

const SHOWN_PATHS = 5

function namedPaths(paths: readonly string[]): string {
  const rest = paths.length - SHOWN_PATHS
  return `${paths.slice(0, SHOWN_PATHS).join(', ')}${rest > 0 ? ` +${rest}` : ''}`
}

/** Why nothing was brought, and what the person can do about it. */
export function cloudResultRefusalText(refused: Refused, t: Translate): string {
  const { reason, branch, size } = refused
  const paths = refused.paths?.length ? namedPaths(refused.paths) : null
  switch (reason) {
    case 'not_a_cloud_chat':
      return t('cloudRunResult.notCloudChat', 'This chat doesn’t run in the cloud.')
    case 'still_working':
      return t(
        'cloudRunResult.stillWorking',
        'Claude is still working. Bring the result when it’s done.'
      )
    case 'no_changes':
      return t('cloudRunResult.noChanges', 'There’s nothing new to bring.')
    case 'unreadable':
      return t(
        'cloudRunResult.unreadable',
        'Orca couldn’t read the result. Check the session and your connection, or ask Claude to report it again.'
      )
    case 'account_changed':
      return t(
        'cloudRunResult.accountChanged',
        'This computer isn’t signed in to the account that started this session. Sign in to it again.'
      )
    case 'too_large':
      return t(
        'cloudRunResult.tooLarge',
        'The patch is {{size}} bytes, more than Orca can read whole. Get the changes from the session.',
        { size: (size ?? 0).toLocaleString(getIntlLocale()) }
      )
    case 'unsafe':
      return t(
        'cloudRunResult.unsafe',
        'The result has a link, a submodule, or a path in .git or outside the workspace: {{paths}}',
        { paths: paths ?? '' }
      )
    case 'does_not_apply':
      return t(
        'cloudRunResult.doesNotApply',
        'The changes don’t apply to this workspace. It may have moved on since the session started.'
      )
    case 'result_changed':
      return t(
        'cloudRunResult.resultChanged',
        'This isn’t the result Claude reported or the one you saw. Bring it again, or check the session.'
      )
    case 'workspace_changed':
      if (!branch) {
        return t(
          'cloudRunResult.patchInTheWay',
          'These files have uncommitted changes here, and the result changes them too: {{paths}}. If you sent them with the copy, the result already has those edits: stash them, then bring it again.',
          { paths: paths ?? '' }
        )
      }
      return paths
        ? t(
            'cloudRunResult.branchUncommitted',
            'This workspace has uncommitted changes: {{paths}}. The branch is downloaded as {{branch}}. Commit or stash them, or merge it yourself.',
            { paths, branch }
          )
        : t(
            'cloudRunResult.branchOwnWork',
            'This workspace has commits or files of its own that the branch doesn’t have. The branch is downloaded as {{branch}} for you to merge.',
            { branch }
          )
  }
}
