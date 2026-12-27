import { CircleAlert, ExternalLink, FileText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { CloudBringBackResult } from '../../../../../../shared/agent-launch/cloud/cloud-run-contract'
import { cloudResultRefusalText } from './native-chat-cloud-result-text'

/** What bringing a cloud result found: ready to apply, applied, or why nothing changed. */
export function NativeChatCloudResultCard({
  result,
  computer,
  workspace,
  busy,
  onApply,
  onViewDiff,
  onOpenSession
}: {
  result: CloudBringBackResult
  computer: string
  workspace: string
  busy: boolean
  onApply: (shown: string) => void
  onViewDiff: (preview: string) => void
  /** Absent until the session's page is known. */
  onOpenSession?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const refused = result.kind === 'refused' ? result : null
  let title: string
  let body: string
  if (result.kind === 'refused') {
    title = t('cloudRunResult.notBrought', 'Result not brought to {{computer}}', { computer })
    body = cloudResultRefusalText(result, t)
  } else {
    const counts = { added: result.added, removed: result.removed, workspace }
    title = result.applied
      ? t('cloudRunResult.applied', 'Changes applied to {{workspace}}', { workspace })
      : t('cloudRunResult.ready', 'Result checked, ready to bring to {{computer}}', { computer })
    body = result.applied
      ? t('cloudRunResult.appliedBody', '{{count}} files, +{{added}} −{{removed}}.', {
          ...counts,
          count: result.files,
          defaultValue_one: '{{count}} file, +{{added}} −{{removed}}.'
        })
      : t(
          'cloudRunResult.readyBody',
          '{{count}} files, +{{added}} −{{removed}}. It applies cleanly to {{workspace}}.',
          {
            ...counts,
            count: result.files,
            defaultValue_one:
              '{{count}} file, +{{added}} −{{removed}}. It applies cleanly to {{workspace}}.'
          }
        )
  }
  // The session is the only place left to get a result Orca can't carry.
  const openSession =
    refused?.reason === 'too_large' || refused?.reason === 'unreadable' ? onOpenSession : undefined

  return (
    <div
      role="status"
      className="flex gap-2.5 rounded-md border border-border bg-muted/20 p-3 text-sm"
    >
      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 space-y-2">
        <div className="space-y-0.5">
          <p className="font-medium">{title}</p>
          <p className="break-words text-muted-foreground">{body}</p>
        </div>
        {result.kind !== 'refused' ? (
          <div className="flex flex-wrap gap-2">
            {result.applied ? null : (
              <Button
                size="xs"
                disabled={busy}
                onClick={() => onApply(result.kind === 'branch' ? result.commit : result.sha256)}
              >
                {t('cloudRunResult.apply', 'Apply changes')}
              </Button>
            )}
            <Button variant="outline" size="xs" onClick={() => onViewDiff(result.preview)}>
              <FileText aria-hidden />
              {t('cloudRunResult.viewDiff', 'View diff')}
            </Button>
          </div>
        ) : openSession ? (
          <Button variant="outline" size="xs" onClick={openSession}>
            <ExternalLink aria-hidden />
            {t('cloudRunResult.openSession', 'Open on claude.ai/code')}
          </Button>
        ) : null}
      </div>
    </div>
  )
}
