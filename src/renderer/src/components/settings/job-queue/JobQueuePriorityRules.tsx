import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import {
  DEFAULT_SCHEDULER_SETTINGS,
  type SchedulerSettings
} from '../../../../../shared/job-scheduler/job-scheduler-types'
import { NumberField } from '../form-controls/SettingsFormControls'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { LinesRow, TextRow } from './JobQueueSettingsFields'
import { invalidPatterns, linesToList } from './job-queue-settings-codec'

const KEYS = [
  'importantPatterns',
  'finishingPatterns',
  'importantBonusMs',
  'finishingBonusMs',
  'finishingWindowMs',
  'learnedBoostMs',
  'learnedBoostMax',
  'learnedBoostHalfLifeDays',
  'maxWaitMs',
  'quickJobMs',
  'concurrencyRaiseIntervalMs',
  'concurrencyLowerIntervalMs',
  'concurrencyCpuHigh',
  'concurrencyCpuLow',
  'concurrencySlowdownRatio',
  'concurrencyOomShrink',
  'concurrencyOomCooldownMs',
  'seedHistoryPath'
] as const

type NumericKey = Exclude<
  (typeof KEYS)[number],
  'importantPatterns' | 'finishingPatterns' | 'seedHistoryPath'
>

/** Pesos da ordem e limiares do máximo automático, com restauração só deles. */
export function JobQueuePriorityRules({
  settings,
  defaults = DEFAULT_SCHEDULER_SETTINGS,
  onUpdate
}: {
  settings: SchedulerSettings
  defaults?: SchedulerSettings
  onUpdate: (patch: Partial<SchedulerSettings>) => void
}): React.JSX.Element {
  const t = useTranslate()
  const patterns = (key: 'importantPatterns' | 'finishingPatterns', label: string) => (
    <LinesRow
      label={label}
      description={t('jobQueue.settings.onePattern', 'One pattern per line.')}
      value={settings[key].join('\n')}
      validate={(text) => {
        const bad = invalidPatterns(linesToList(text))
        return bad.length
          ? t('jobQueue.settings.invalidPattern', 'Invalid pattern: {{value0}}', {
              value0: bad[0]
            })
          : null
      }}
      onCommit={(text) => onUpdate({ [key]: linesToList(text) })}
    />
  )
  const number = (
    key: NumericKey,
    label: string,
    { unit, min, max, step = 1 }: { unit: number; min: number; max?: number; step?: number }
  ) => (
    <NumberField
      label={label}
      value={settings[key] / unit}
      min={min}
      max={max}
      step={step}
      onChange={(v) => onUpdate({ [key]: unit === 1 ? v : Math.round(v * unit) })}
    />
  )
  return (
    <>
      <SettingsGroup
        title={t('jobQueue.settings.priorityRules', 'Priority')}
        action={
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              onUpdate(Object.fromEntries(KEYS.map((k) => [k, defaults[k]])))
            }
          >
            {t('jobQueue.settings.restorePriority', 'Restore defaults')}
          </Button>
        }
      >
        {patterns(
          'importantPatterns',
          t('jobQueue.settings.importantPatterns', 'Important commands')
        )}
        {patterns(
          'finishingPatterns',
          t('jobQueue.settings.finishingPatterns', 'Signs a project is about to finish')
        )}
        {number(
          'importantBonusMs',
          t('jobQueue.settings.importantBonusMs', 'Head start for important commands (s)'),
          { unit: 1000, min: 0 }
        )}
        {number(
          'finishingBonusMs',
          t('jobQueue.settings.finishingBonusMs', 'Head start for finishing projects (s)'),
          { unit: 1000, min: 0 }
        )}
        {number(
          'finishingWindowMs',
          t('jobQueue.settings.finishingWindowMs', 'How long a release signal counts (s)'),
          { unit: 1000, min: 0 }
        )}
        {number(
          'learnedBoostMs',
          t('jobQueue.settings.learnedBoostMs', 'Weight of each manual reorder (s)'),
          { unit: 1000, min: 0 }
        )}
        {number(
          'learnedBoostMax',
          t('jobQueue.settings.learnedBoostMax', 'Largest learned adjustment'),
          { unit: 1, min: 0, max: 100 }
        )}
        {number(
          'learnedBoostHalfLifeDays',
          t('jobQueue.settings.learnedBoostHalfLifeDays', 'Days for a learned adjustment to halve'),
          { unit: 1, min: 0.1 }
        )}
        {number(
          'maxWaitMs',
          t('jobQueue.settings.maxWaitMs', 'Longest wait before going first (s)'),
          { unit: 1000, min: 1 }
        )}
        {number('quickJobMs', t('jobQueue.settings.quickJobMs', 'Counts as quick up to (s)'), {
          unit: 1000,
          min: 0
        })}
      </SettingsGroup>
      <SettingsGroup
        title={t('jobQueue.settings.tuningRules', 'Automatic maximum tuning')}
        description={t(
          'jobQueue.settings.tuningRulesDescription',
          'On a host with vps-heavy, the CPU thresholds and the intervals are the same as in All queue parameters, Automatic maximum, and apply to every command.'
        )}
      >
        {number(
          'concurrencyRaiseIntervalMs',
          t('jobQueue.settings.concurrencyRaiseIntervalMs', 'Seconds between increases'),
          { unit: 1000, min: 0 }
        )}
        {number(
          'concurrencyLowerIntervalMs',
          t('jobQueue.settings.concurrencyLowerIntervalMs', 'Seconds between decreases'),
          { unit: 1000, min: 0 }
        )}
        {number(
          'concurrencyCpuHigh',
          t('jobQueue.settings.concurrencyCpuHigh', 'CPU load that lowers the maximum (0 to 1)'),
          { unit: 1, min: 0.1, max: 1, step: 0.01 }
        )}
        {number(
          'concurrencyCpuLow',
          t('jobQueue.settings.concurrencyCpuLow', 'CPU load that still allows raising (0 to 1)'),
          { unit: 1, min: 0, max: 1, step: 0.01 }
        )}
        {number(
          'concurrencySlowdownRatio',
          t(
            'jobQueue.settings.concurrencySlowdownRatio',
            'Slowdown that lowers the maximum (times)'
          ),
          { unit: 1, min: 1.05, step: 0.05 }
        )}
        {number(
          'concurrencyOomShrink',
          t(
            'jobQueue.settings.concurrencyOomShrink',
            'Share of the maximum kept after a memory kill'
          ),
          { unit: 1, min: 0.1, max: 0.9, step: 0.05 }
        )}
        {number(
          'concurrencyOomCooldownMs',
          t(
            'jobQueue.settings.concurrencyOomCooldownMs',
            'Seconds without raising after a memory kill'
          ),
          { unit: 1000, min: 0 }
        )}
        <TextRow
          label={t('jobQueue.settings.seedHistoryPath', 'History imported on first use')}
          description={t(
            'jobQueue.settings.seedHistoryPathDescription',
            'A vps-heavy history.jsonl file. Imported only once.'
          )}
          value={settings.seedHistoryPath}
          placeholder={DEFAULT_SCHEDULER_SETTINGS.seedHistoryPath}
          onCommit={(seedHistoryPath) => onUpdate({ seedHistoryPath })}
        />
      </SettingsGroup>
    </>
  )
}
