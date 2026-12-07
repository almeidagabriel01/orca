import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { getIntlLocale } from '@/i18n/intl-locale'
import type { PinnedSignature } from '../../../../../shared/job-scheduler/job-scheduler-types'
import {
  callQueueListPinned,
  callQueueReleasePinned
} from '@/components/status-bar/resources/popover/resource-heavy-queue-offload'
import { SettingsGroup } from '../section-layout/SettingsGroup'

function formatShortDate(epochMs: number): string {
  try {
    return new Intl.DateTimeFormat(getIntlLocale(), {
      dateStyle: 'short',
      timeStyle: 'short'
    }).format(new Date(epochMs))
  } catch {
    return ''
  }
}

/** Shows command signatures pinned to the VPS by learning, with a button to release each one. */
export function JobQueuePinnedSection({
  initialPinned
}: {
  initialPinned?: PinnedSignature[]
}): React.JSX.Element {
  const t = useTranslate()
  const [pinned, setPinned] = useState<PinnedSignature[]>(initialPinned ?? [])
  const [releasing, setReleasing] = useState<string | null>(null)

  useEffect(() => {
    if (initialPinned !== undefined) {
      setPinned(initialPinned)
      return
    }
    let cancelled = false
    void callQueueListPinned().then(
      (res) => {
        if (!cancelled && Array.isArray(res?.pinned)) {
          setPinned(res.pinned)
        }
      },
      () => {
        // RPC may not be ready yet; keep empty list cleanly.
      }
    )
    return () => {
      cancelled = true
    }
  }, [initialPinned])

  const release = (signature: string): void => {
    setReleasing(signature)
    const run =
      initialPinned !== undefined
        ? Promise.resolve()
        : callQueueReleasePinned(signature).catch(() => undefined)
    void run.finally(() => {
      setPinned((list) => list.filter((item) => item.signature !== signature))
      setReleasing(null)
    })
  }

  return (
    <SettingsGroup title={t('jobQueue.settings.learningPinned', 'Learning · Pinned to VPS')}>
      {pinned.length === 0 ? (
        <div className="px-4 py-3 text-xs text-muted-foreground">
          {t(
            'jobQueue.settings.learningPinnedEmpty',
            'No command is pinned to the VPS. Commands that fail on the Mac or need local state appear here.'
          )}
        </div>
      ) : (
        <ul className="divide-y divide-border/60" data-job-queue-pinned-list>
          {pinned.map((item) => (
            <li
              key={item.signature}
              className="flex items-start justify-between gap-3 px-4 py-3"
              data-job-queue-pinned={item.signature}
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="truncate text-sm font-medium text-foreground">{item.label}</p>
                <p className="text-xs text-muted-foreground">{item.reason}</p>
                <p className="truncate font-mono text-2xs text-muted-foreground/80">
                  {item.signature}
                  {item.expiresAt !== null
                    ? ` · ${t('jobQueue.settings.pinnedExpires', 'until {{value0}}', {
                        value0: formatShortDate(item.expiresAt)
                      })}`
                    : ` · ${t('jobQueue.settings.pinnedSince', 'since {{value0}}', {
                        value0: formatShortDate(item.since)
                      })}`}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={releasing === item.signature}
                onClick={() => release(item.signature)}
              >
                {t('jobQueue.settings.releasePinned', 'Release')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </SettingsGroup>
  )
}
