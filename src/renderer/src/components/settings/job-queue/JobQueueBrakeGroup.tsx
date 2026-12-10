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
            label={t('jobQueue.settings.brakeCpuPsiLow', 'CPU pressure that releases it')}
            description={t(
              'jobQueue.settings.brakeCpuPsiLowDescription',
              'Below this the brake lets go. Between this and the trigger above it only lets go after the time below.'
            )}
            value={s.brakeCpuPsiLow}
            min={1}
            step={5}
            integer
            suffix="%"
            onChange={(v) => onUpdate({ brakeCpuPsiLow: Math.round(v) })}
          />
          <NumberField
            label={t('jobQueue.settings.brakeBandRelease', 'Release time between the two')}
            description={t(
              'jobQueue.settings.brakeBandReleaseDescription',
              'A CPU-only brake lets go after CPU pressure stays below the trigger for this long, so it never stays stuck.'
            )}
            value={s.brakeBandReleaseS}
            min={10}
            step={30}
            integer
            suffix="s"
            onChange={(v) => onUpdate({ brakeBandReleaseS: Math.round(v) })}
          />
          <NumberField
            label={t('jobQueue.settings.brakeGuarantee', 'Commands a CPU-only brake never blocks')}
            description={t(
              'jobQueue.settings.brakeGuaranteeDescription',
              'This many heavy commands can always run when memory allows. Memory, disk and swap pressure still stop everything.'
            )}
            value={s.brakeGuaranteeJobs}
            min={1}
            step={1}
            integer
            onChange={(v) => onUpdate({ brakeGuaranteeJobs: Math.round(v) })}
          />
          <SettingsSwitchRow
            label={t('jobQueue.settings.brakeCpuSoft', 'Trust history over CPU load')}
            description={t(
              'jobQueue.settings.brakeCpuSoftDescription',
              'A command whose past runs show it fits is admitted even when CPU is high. Commands with no history still go one at a time.'
            )}
            checked={s.brakeCpuSoft}
            onChange={() => onUpdate({ brakeCpuSoft: !s.brakeCpuSoft })}
          />
          <NumberField
            label={t('jobQueue.settings.brakeStallLat', 'Hang: response time that counts')}
            description={t(
              'jobQueue.settings.brakeStallLatDescription',
              'If a trivial command takes longer than this, the machine is hung: the newest least important command is paused at once and the mix is remembered.'
            )}
            value={s.brakeStallLatMs}
            min={100}
            step={100}
            integer
            suffix="ms"
            onChange={(v) => onUpdate({ brakeStallLatMs: Math.round(v) })}
          />
          <SettingsSwitchRow
            label={t('jobQueue.settings.brakeStallTests', 'Pause tests when hung')}
            description={t(
              'jobQueue.settings.brakeStallTestsDescription',
              'On a real hang, tests can be paused too (never killed). Off keeps tests running.'
            )}
            checked={s.brakeStallPauseTests}
            onChange={() => onUpdate({ brakeStallPauseTests: !s.brakeStallPauseTests })}
          />
          <NumberField
            label={t('jobQueue.settings.brakeStallHalfLife', 'Remember a hang for')}
            description={t(
              'jobQueue.settings.brakeStallHalfLifeDescription',
              'Half-life in hours of a command mix that hung the machine. It is not repeated until there is spare memory.'
            )}
            value={s.brakeStallHalfLifeH}
            min={1}
            step={24}
            integer
            suffix="h"
            onChange={(v) => onUpdate({ brakeStallHalfLifeH: Math.round(v) })}
          />
          <NumberField
            label={t('jobQueue.settings.brakeStallSlack', 'Spare memory that lets a hung mix run')}
            value={s.brakeStallSlackMB}
            min={0}
            step={1000}
            integer
            suffix="MB"
            onChange={(v) => onUpdate({ brakeStallSlackMB: Math.round(v) })}
          />
          <NumberField
            label={t('jobQueue.settings.brakeStallMemFull', 'Hang: memory stall that counts')}
            description={t(
              'jobQueue.settings.brakeStallMemFullDescription',
              'Memory pressure where all tasks stall (PSI full, %) that counts as a hang.'
            )}
            value={s.brakeStallMemFull}
            min={1}
            step={5}
            integer
            suffix="%"
            onChange={(v) => onUpdate({ brakeStallMemFull: Math.round(v) })}
          />
          <NumberField
            label={t('jobQueue.settings.brakeStallIoFull', 'Hang: disk stall that counts')}
            description={t(
              'jobQueue.settings.brakeStallIoFullDescription',
              'Disk pressure where all tasks stall (PSI full, %) that counts as a hang.'
            )}
            value={s.brakeStallIoFull}
            min={1}
            step={5}
            integer
            suffix="%"
            onChange={(v) => onUpdate({ brakeStallIoFull: Math.round(v) })}
          />
          <NumberField
            label={t('jobQueue.settings.brakeStallSustainS', 'Hang: seconds before cutting')}
            description={t(
              'jobQueue.settings.brakeStallSustainSDescription',
              'How long the hang signal must last before the newest least important command is paused.'
            )}
            value={s.brakeStallSustainS}
            min={1}
            step={2}
            integer
            suffix="s"
            onChange={(v) => onUpdate({ brakeStallSustainS: Math.round(v) })}
          />
          <NumberField
            label={t('jobQueue.settings.brakeKnownSamples', 'Runs that count as history')}
            description={t(
              'jobQueue.settings.brakeKnownSamplesDescription',
              'How many past runs make the cost of a command known, so CPU load alone no longer holds it.'
            )}
            value={s.brakeKnownSamples}
            min={1}
            step={1}
            integer
            onChange={(v) => onUpdate({ brakeKnownSamples: Math.round(v) })}
          />
          <NumberField
            label={t('jobQueue.settings.brakeStallMaxWaitS', 'Longest wait for a hung mix')}
            description={t(
              'jobQueue.settings.brakeStallMaxWaitSDescription',
              'A command in a mix that hung the machine waits at most this long, then runs anyway.'
            )}
            value={s.brakeStallMaxWaitS}
            min={10}
            step={300}
            integer
            suffix="s"
            onChange={(v) => onUpdate({ brakeStallMaxWaitS: Math.round(v) })}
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
      />
    </SettingsGroup>
  )
}
