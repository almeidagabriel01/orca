import type { AgentSessionStatusSummary } from '../../../src/shared/agent-session/agent-session-wire'
import type { CloudBringBackResult } from '../../../src/shared/agent-launch/cloud/cloud-run-contract'
import type { Translate } from '../i18n/mobile-i18n'

/** The bar's last word, from what the last read said over what the chat shows. */
export function cloudChatStateLabel(
  t: Translate,
  summary: AgentSessionStatusSummary,
  now: number
): string | undefined {
  const { cloud, status, turnOutcome } = summary
  if (cloud?.quietSince !== undefined) {
    return t('cloudRun.chat.quietShort', 'No news for {{count}}m', {
      count: Math.max(0, Math.floor((now - cloud.quietSince) / 60_000))
    })
  }
  if (status === 'working') {
    return t('cloudRun.chat.working', 'Working')
  }
  if (status === 'attention' || cloud?.readState === 'waiting') {
    return t('cloudRun.chat.waiting', 'Waiting for input')
  }
  if (cloud?.readState === 'failed' || turnOutcome === 'failure') {
    return t('cloudRun.chat.failed', 'Failed')
  }
  return cloud?.readState === 'done' || turnOutcome ? t('cloudRun.chat.done', 'Done') : undefined
}

type Refused = Extract<CloudBringBackResult, { kind: 'refused' }>

function refusalReason(t: Translate, refused: Refused): string {
  switch (refused.reason) {
    case 'not_a_cloud_chat':
      return t('cloudRun.result.notCloud', 'This chat doesn’t run in Claude Cloud.')
    case 'still_working':
      return t(
        'cloudRun.result.stillWorking',
        'Claude is still working. Try again when it finishes.'
      )
    case 'no_changes':
      return t('cloudRun.result.noChanges', 'The session changed no files.')
    case 'unreadable':
      return t('cloudRun.result.unreadable', 'Orca couldn’t read the result from this session.')
    case 'account_changed':
      return t(
        'cloudRun.result.accountChanged',
        'The account this session runs on has another login now. Sign in to it again.'
      )
    case 'too_large':
      return t(
        'cloudRun.result.tooLarge',
        'The changes are too large to arrive whole ({{size}} KB). Get them on claude.ai/code.',
        { size: refused.size === undefined ? '?' : Math.ceil(refused.size / 1024) }
      )
    case 'unsafe':
      return t(
        'cloudRun.result.unsafe',
        'The changes add a link or a submodule, or name a file outside the workspace. Orca won’t apply them.'
      )
    case 'does_not_apply':
      return t('cloudRun.result.doesNotApply', 'The changes don’t apply to this workspace.')
    case 'workspace_changed':
      return t(
        'cloudRun.result.workspaceChanged',
        'This workspace has commits or changes of its own, so nothing was applied.'
      )
    case 'result_changed':
      return t(
        'cloudRun.result.changed',
        'The result changed since you looked at it. Bring it again.'
      )
  }
}

export function cloudRefusalText(t: Translate, refused: Refused): string {
  return [
    refusalReason(t, refused),
    refused.paths?.length
      ? t('cloudRun.result.files', 'Files: {{files}}', { files: refused.paths.join(', ') })
      : null,
    refused.branch
      ? t('cloudRun.result.branch', 'The branch {{branch}} is here to merge.', {
          branch: refused.branch
        })
      : null
  ]
    .filter(Boolean)
    .join(' ')
}
