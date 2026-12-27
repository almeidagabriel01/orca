import { CircleAlert, ExternalLink, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cloudAccountNoticeParts } from './cloud-account-notice-parts'
import { openHttpLink } from '@/lib/browser/navigation/http-link-routing'
import { cn } from '@/lib/class-names'
import { useNow } from '@/lib/window-activity/use-now'
import {
  CLOUD_NEW_SESSION_PREFIX,
  CLOUD_READ_AGAIN_MESSAGE
} from '../../../../../../shared/agent-launch/cloud/cloud-read-actions'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useStructuredAgentSessionCloudStatus } from '../../session/status/structured-agent-session-status-hooks'

/** What the person first asked for: the task a new session starts on. */
function firstAsk(messages: readonly NativeChatMessage[]): string {
  const first = messages.find((message) => message.role === 'user')
  return (first?.blocks ?? [])
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('\n')
}

/** Says what Orca doesn't know about a cloud session: unreadable, gone, or quiet for long. */
export function NativeChatCloudReadNotice({
  sessionId,
  target,
  messages,
  partial,
  send,
  stop
}: {
  sessionId: string
  target: RuntimeClientTarget
  messages: readonly NativeChatMessage[]
  /** Older messages aren't loaded, so the first one here may not be the task. */
  partial: boolean
  send: (text: string) => void
  /** Stops the running turn, so the next message goes out now; absent when none can stop. */
  stop: (() => unknown) | undefined
}): React.JSX.Element | null {
  const t = useTranslate()
  const cloud = useStructuredAgentSessionCloudStatus(sessionId, target)
  const [keptWaiting, setKeptWaiting] = useState<number | null>(null)
  const unreadable = cloud?.readState === 'unreadable'
  // Ticks only while the notice says how long ago the last read was.
  const now = useNow(60_000, unreadable)
  const quietSince = cloud?.readState === 'working' ? cloud.quietSince : undefined
  if (!unreadable && (quietSince === undefined || quietSince === keptWaiting)) {
    return null
  }
  const missing = unreadable && cloud?.sessionMissing === true
  const task = missing && !partial ? firstAsk(messages) : ''
  const tryAgain = (
    <Button variant="outline" size="sm" onClick={() => send(CLOUD_READ_AGAIN_MESSAGE)}>
      <RefreshCw />
      {t('cloudRunRead.tryAgain', 'Try again')}
    </Button>
  )
  const lastRead = cloud?.readAt
    ? t('cloudRunRead.lastRead', 'The last read was {{count}} minutes ago.', {
        count: Math.max(1, Math.round((now - cloud.readAt) / 60_000)),
        defaultValue_one: 'The last read was {{count}} minute ago.'
      })
    : null
  const account = cloud?.accountProblem
    ? cloudAccountNoticeParts(t, cloud.accountProblem, cloud.account?.label)
    : null
  const [title, body, actions] = account
    ? [
        account[0],
        account[1],
        <>
          {account[2]}
          {tryAgain}
        </>
      ]
    : missing
      ? [
          t('cloudRunRead.notFoundTitle', 'Session not found'),
          t(
            'cloudRunRead.notFoundBody',
            'Claude answered that this session does not exist. Orca can’t tell if it is really gone. What Orca already read stays here.'
          ),
          <>
            <Button
              size="sm"
              disabled={!task}
              onClick={() => send(`${CLOUD_NEW_SESSION_PREFIX}${task}`)}
            >
              {t('cloudRunRead.newSession', 'Start a new session')}
            </Button>
            {tryAgain}
          </>
        ]
      : unreadable
        ? [
            t('cloudRunRead.cantReadTitle', 'Can’t read this session'),
            [
              t(
                'cloudRunRead.cantReadBody',
                'Orca doesn’t know if Claude is working, waiting or done.'
              ),
              lastRead,
              t('cloudRunRead.mayStillRun', 'The session may still be running.')
            ]
              .filter(Boolean)
              .join(' '),
            <>
              {cloud?.url ? (
                <Button
                  size="sm"
                  onClick={() => openHttpLink(cloud.url!, { forceSystemBrowser: true })}
                >
                  <ExternalLink />
                  {t('cloudRunRead.open', 'Open on claude.ai/code')}
                </Button>
              ) : null}
              {tryAgain}
            </>
          ]
        : [
            t('cloudRunRead.quietTitle', 'No news for 30 minutes'),
            t(
              'cloudRunRead.quietBody',
              'Claude has not said it finished, and nothing changed. A long command may be running, or the session may have stopped. Asking for an update interrupts a running command.'
            ),
            <>
              <Button size="sm" onClick={() => setKeptWaiting(quietSince ?? null)}>
                {t('cloudRunRead.keepWaiting', 'Keep waiting')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void Promise.resolve(stop?.()).then(() =>
                    send(t('cloudRunRead.updateRequest', 'Give me a short status update.'))
                  )
                }}
              >
                {t('cloudRunRead.askUpdate', 'Ask for an update')}
              </Button>
            </>
          ]
  return (
    <div className="mx-auto w-full max-w-(--chat-content-max-width) px-3 pt-2 sm:px-4">
      <div
        role="status"
        className="flex gap-2 rounded-md border border-border bg-muted/20 p-3 text-sm"
      >
        <CircleAlert
          aria-hidden
          className={cn(
            'mt-0.5 size-4 shrink-0',
            unreadable ? 'text-destructive' : 'text-muted-foreground'
          )}
        />
        <div className="min-w-0 space-y-1">
          <p className="font-medium text-foreground">{title}</p>
          <p className="text-muted-foreground">{body}</p>
          <div className="flex flex-wrap gap-2 pt-1">{actions}</div>
        </div>
      </div>
    </div>
  )
}
