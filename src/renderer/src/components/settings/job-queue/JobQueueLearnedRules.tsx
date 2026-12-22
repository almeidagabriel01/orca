import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { getIntlLocale } from '@/i18n/i18n'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { queueTargetFor } from '@/components/status-bar/resources/popover/queue-offload-state'
import type { LearnedRule } from '../../../../../shared/job-scheduler/vps-heavy-learned-rules'
import { SettingsGroup } from '../section-layout/SettingsGroup'

const RPC_TIMEOUT_MS = 8_000

function formatShortDate(epochSeconds: number): string {
  try {
    return new Intl.DateTimeFormat(getIntlLocale(), {
      dateStyle: 'short',
      timeStyle: 'short'
    }).format(new Date(epochSeconds * 1000))
  } catch {
    return ''
  }
}

/** Rules the vps-heavy script learned from slow moments, with a button to delete each one. */
export function JobQueueLearnedRules({ hostId = 'local' }: { hostId?: string }): React.JSX.Element {
  const t = useTranslate()
  const [rules, setRules] = useState<LearnedRule[]>([])

  useEffect(() => {
    let cancelled = false
    void callRuntimeRpc<{ rules: LearnedRule[] }>(
      queueTargetFor(hostId),
      'queue.listRules',
      {},
      { timeoutMs: RPC_TIMEOUT_MS, background: true }
    ).then(
      (res) => !cancelled && Array.isArray(res?.rules) && setRules(res.rules),
      () => {
        // Host without `queue.listRules` (older version): the list stays empty.
      }
    )
    return () => {
      cancelled = true
    }
  }, [hostId])

  const remove = (id: string): void => {
    setRules((list) => list.filter((rule) => rule.id !== id))
    void callRuntimeRpc(
      queueTargetFor(hostId),
      'queue.deleteRule',
      { id },
      { timeoutMs: RPC_TIMEOUT_MS }
    ).catch(() => undefined)
  }

  const condition = (rule: LearnedRule): string =>
    rule.kind === 'load'
      ? t('jobQueue.rules.load', 'CPU pressure ≥ {{value0}}% with ≥ {{value1}} heavy jobs', {
          value0: rule.cpuPsi ?? 0,
          value1: rule.heavy ?? 0
        })
      : rule.kind === 'io'
        ? t('jobQueue.rules.io', 'Disk pressure ≥ {{value0}}% with ≥ {{value1}} heavy jobs', {
            value0: rule.ioPsi ?? 0,
            value1: rule.heavy ?? 0
          })
        : t('jobQueue.rules.pair', 'Together: {{value0}}', {
            value0: (rule.classes ?? []).join(' + ')
          })

  return (
    <SettingsGroup title={t('jobQueue.rules.title', 'Learned rules')}>
      {rules.length === 0 ? (
        <div className="px-4 py-3 text-xs text-muted-foreground">
          {t(
            'jobQueue.rules.empty',
            'No learned rule yet. The queue writes one when jobs get much slower than normal.'
          )}
        </div>
      ) : (
        <ul className="divide-y divide-border/60" data-job-queue-rules-list>
          {rules.map((rule) => (
            <li
              key={rule.id}
              className="flex items-start justify-between gap-3 px-4 py-3"
              data-job-queue-rule={rule.id}
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="truncate text-sm font-medium text-foreground">{condition(rule)}</p>
                <p className="text-xs text-muted-foreground">{rule.why}</p>
                <p className="truncate font-mono text-2xs text-muted-foreground/80">
                  {rule.id} ·{' '}
                  {t('jobQueue.rules.seen', '{{value0}}x, last {{value1}}', {
                    value0: rule.hits,
                    value1: formatShortDate(rule.last)
                  })}
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => remove(rule.id)}>
                {t('jobQueue.rules.delete', 'Delete')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </SettingsGroup>
  )
}
