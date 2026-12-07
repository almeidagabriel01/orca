import { useTranslate } from '@/i18n/use-translate'
import {
  DEFAULT_SCHEDULER_SETTINGS,
  type SchedulerSettings
} from '../../../../../shared/job-scheduler/job-scheduler-types'
import { NumberField, SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { LinesRow, TextRow } from './JobQueueSettingsFields'
import { invalidPatterns, linesToList } from './job-queue-settings-codec'

type NumericKey =
  | 'macSuccessesToTrust'
  | 'macEnvFailureExpireDays'
  | 'macOverheadMs'
  | 'macSpeedFactor'
  | 'macProbeCacheMs'
  | 'replanIntervalMs'
  | 'metricsIntervalMs'
  | 'killGraceMs'
  | 'maxOutputBytes'
  | 'finishedJobsKept'

/** How the queue starts learning about the Mac, and how it runs a command. */
export function JobQueueExecutionRules({
  settings,
  onUpdate
}: {
  settings: SchedulerSettings
  onUpdate: (patch: Partial<SchedulerSettings>) => void
}): React.JSX.Element {
  const t = useTranslate()
  const patternError = (text: string): string | null => {
    const bad = invalidPatterns(linesToList(text))
    return bad.length
      ? t('jobQueue.settings.invalidPattern', 'Invalid pattern: {{value0}}', { value0: bad[0] })
      : null
  }
  const patterns = (
    key: 'vpsHeuristicPatterns' | 'macHeuristicPatterns',
    label: string,
    description: string
  ): React.JSX.Element => (
    <LinesRow
      label={label}
      description={description}
      value={settings[key].join('\n')}
      validate={patternError}
      onCommit={(text) => onUpdate({ [key]: linesToList(text) })}
    />
  )
  const number = (key: NumericKey, label: string, unit: number, min: number): React.JSX.Element => (
    <NumberField
      label={label}
      value={settings[key] / unit}
      min={min}
      step={key === 'macSpeedFactor' ? 0.1 : 1}
      integer={unit === 1 && key !== 'macSpeedFactor'}
      onChange={(v) => onUpdate({ [key]: key === 'macSpeedFactor' ? v : Math.round(v * unit) })}
    />
  )
  return (
    <>
      <SettingsGroup title={t('jobQueue.settings.learningRules', 'Learning about the Mac')}>
        <SettingsSwitchRow
          label={t('jobQueue.settings.exploration', 'Try new commands on the Mac')}
          description={t(
            'jobQueue.settings.explorationDescription',
            'Only when the VPS is full and the Mac is idle.'
          )}
          checked={settings.explorationEnabled}
          onChange={() => onUpdate({ explorationEnabled: !settings.explorationEnabled })}
        />
        {patterns(
          'macHeuristicPatterns',
          t('jobQueue.settings.macPatterns', 'May try the Mac'),
          t('jobQueue.settings.macPatternsDescription', 'Starting guess, one pattern per line.')
        )}
        {patterns(
          'vpsHeuristicPatterns',
          t('jobQueue.settings.vpsPatterns', 'Start on the VPS'),
          t('jobQueue.settings.vpsPatternsDescription', 'Starting guess, one pattern per line.')
        )}
        {number(
          'macSuccessesToTrust',
          t('jobQueue.settings.macTrust', 'Mac successes to trust a command'),
          1,
          1
        )}
        {number(
          'macEnvFailureExpireDays',
          t('jobQueue.settings.macFailureDays', 'Days a Mac failure keeps a command on the VPS'),
          1,
          0
        )}
        {number(
          'macOverheadMs',
          t('jobQueue.settings.macOverhead', 'Extra seconds to go to the Mac'),
          1000,
          0
        )}
        {number(
          'macSpeedFactor',
          t('jobQueue.settings.macSpeed', 'Mac duration compared to the VPS'),
          1,
          0.1
        )}
      </SettingsGroup>
      <SettingsGroup title={t('jobQueue.settings.execution', 'Running commands')}>
        <TextRow
          label={t('jobQueue.settings.macAlias', 'Mac SSH alias')}
          description={t(
            'jobQueue.settings.macAliasDescription',
            'The SSH host name the queue uses to reach the Mac.'
          )}
          value={settings.macAlias}
          placeholder={DEFAULT_SCHEDULER_SETTINGS.macAlias}
          onCommit={(macAlias) => onUpdate({ macAlias })}
        />
        <TextRow
          label={t('jobQueue.settings.shell', 'Shell')}
          description={t('jobQueue.settings.shellDescription', 'Runs each command with -lc.')}
          value={settings.shell}
          placeholder={DEFAULT_SCHEDULER_SETTINGS.shell}
          onCommit={(shell) => onUpdate({ shell })}
        />
        {number(
          'macProbeCacheMs',
          t('jobQueue.settings.macProbeCache', 'Seconds to trust a Mac check'),
          1000,
          0
        )}
        {number(
          'replanIntervalMs',
          t('jobQueue.settings.replan', 'Seconds between replans'),
          1000,
          1
        )}
        {number(
          'metricsIntervalMs',
          t('jobQueue.settings.metrics', 'Seconds between memory and CPU samples'),
          1000,
          1
        )}
        {number(
          'killGraceMs',
          t('jobQueue.settings.killGrace', 'Seconds before force stop'),
          1000,
          0
        )}
        {number(
          'maxOutputBytes',
          t('jobQueue.settings.maxOutput', 'Output kept per job (KB)'),
          1024,
          1
        )}
        {number(
          'finishedJobsKept',
          t('jobQueue.settings.finishedKept', 'Finished jobs kept'),
          1,
          0
        )}
      </SettingsGroup>
    </>
  )
}
