import type { SchedulerSettings } from '../../../../../shared/job-scheduler/job-scheduler-types'
import { useTranslate } from '@/i18n/use-translate'
import { NumberField, SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { LinesRow } from './JobQueueSettingsFields'

const parseProjects = (text: string): string[] =>
  [
    ...new Set(
      text
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
    )
  ].slice(0, 50)

/** Freio de sobrecarga do vps-heavy e prioridade por projeto; o resto dos limiares fica em native.json. */
export function JobQueueBrakeGroup({
  settings: s,
  onUpdate
}: {
  settings: SchedulerSettings
  onUpdate: (patch: Partial<SchedulerSettings>) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <SettingsGroup title={t('jobQueue.settings.brake', 'Overload brake')}>
      <SettingsSwitchRow
        label={t('jobQueue.settings.brakeEnabled', 'Pause the least important command on overload')}
        description={t(
          'jobQueue.settings.brakeEnabledDescription',
          'On sustained CPU, memory or disk pressure, stop admitting commands and freeze the least important running one. It resumes on its own. Deploys, releases, measurements and commands holding a shared lock are never paused.'
        )}
        checked={s.brakeEnabled}
        onChange={() => onUpdate({ brakeEnabled: !s.brakeEnabled })}
      />
      {s.brakeEnabled ? (
        <>
          <NumberField
            label={t('jobQueue.settings.brakeCpuPsi', 'CPU pressure that triggers it')}
            description={t(
              'jobQueue.settings.brakeCpuPsiDescription',
              'Percent of time tasks wait for a CPU (10 s average). It must stay above this for a while.'
            )}
            value={s.brakeCpuPsi}
            min={5}
            step={5}
            integer
            suffix="%"
            onChange={(v) => onUpdate({ brakeCpuPsi: Math.round(v) })}
          />
          <NumberField
            label={t('jobQueue.settings.brakeFreeMem', 'Free memory that triggers it')}
            value={s.brakeFreeMemMB}
            min={0}
            step={100}
            integer
            suffix="MB"
            onChange={(v) => onUpdate({ brakeFreeMemMB: Math.round(v) })}
          />
          <NumberField
            label={t('jobQueue.settings.brakeMaxPause', 'Longest pause')}
            description={t(
              'jobQueue.settings.brakeMaxPauseDescription',
              'A paused command resumes after this long even if the load stays high. Pauses can trip test timeouts.'
            )}
            value={s.brakeMaxPauseS}
            min={10}
            step={30}
            integer
            suffix="s"
            onChange={(v) => onUpdate({ brakeMaxPauseS: Math.round(v) })}
          />
        </>
      ) : null}
      <LinesRow
        label={t('jobQueue.settings.projectPriority', 'Priority projects')}
        description={t(
          'jobQueue.settings.projectPriorityDescription',
          'One project per line. Their commands go ahead of the others in the queue, including ones already waiting. Nothing running is stopped, and the brake pauses these last. For an expiry use `vps-heavy priority set <project> --for 2h`.'
        )}
        value={s.projectPriorities.join('\n')}
        onCommit={(text) => onUpdate({ projectPriorities: parseProjects(text) })}
        placeholder="orca"
      />
    </SettingsGroup>
  )
}
