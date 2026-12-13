import type { SchedulerSettings } from '../../../../../shared/job-scheduler/job-scheduler-types'
import { useTranslate } from '@/i18n/use-translate'
import { overlayPanelSettings } from '../../../../../shared/job-scheduler/vps-heavy-params'
import { NumberField, SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { LinesRow } from './JobQueueSettingsFields'
import type { QueueParams } from './use-queue-params'

const parseProjects = (text: string): string[] =>
  [
    ...new Set(
      text
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
    )
  ].slice(0, 50)

/** Freio de sobrecarga do vps-heavy e prioridade por projeto; o restante fica em Todos os parâmetros da fila. */
export function JobQueueBrakeGroup({
  settings,
  onUpdate,
  params
}: {
  settings: SchedulerSettings
  onUpdate: (patch: Partial<SchedulerSettings>) => void
  /** Valores do native.json do host: o que vale ganha do que o painel guardou. */
  params?: QueueParams
}): React.JSX.Element {
  const t = useTranslate()
  const s = params?.values ? overlayPanelSettings(settings, params.values) : settings
  const cpuAlone = params?.values?.['brake.cpuAlone'] === true
  return (
    <SettingsGroup title={t('jobQueue.settings.brake', 'Overload brake')}>
      <SettingsSwitchRow
        label={t('jobQueue.settings.brakeEnabled', 'Brake the queue on overload')}
        description={t(
          'jobQueue.settings.brakeEnabledDescription',
          'When pressure persists, the queue stops admitting commands and may pause running commands. They resume automatically as pressure eases.'
        )}
        checked={s.brakeEnabled}
        onChange={() => onUpdate({ brakeEnabled: !s.brakeEnabled })}
      />
      {s.brakeEnabled ? (
        <>
          {params?.values ? (
            <SettingsSwitchRow
              label={t('jobQueue.settings.brakeCpuAlone', 'Let CPU or load brake by itself')}
              description={t(
                'jobQueue.settings.brakeCpuAloneDescription',
                'Off (default): CPU and load never brake alone, only memory, disk, swap or latency do. On: the CPU fields below apply.'
              )}
              checked={cpuAlone}
              onChange={() => params.set({ 'brake.cpuAlone': !cpuAlone })}
            />
          ) : null}
          {cpuAlone || !params?.values ? (
            <>
              <NumberField
                label={t('jobQueue.settings.brakeCpuPsi', 'CPU pressure that triggers it')}
                description={t(
                  'jobQueue.settings.brakeCpuPsiDescription',
                  'Percent of time tasks wait for a CPU (10 s average). It must stay above this for a while.'
                )}
                value={s.brakeCpuPsi}
                max={100}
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
                max={100}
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
                max={86400}
                min={10}
                step={30}
                integer
                suffix="s"
                onChange={(v) => onUpdate({ brakeBandReleaseS: Math.round(v) })}
              />
            </>
          ) : null}
          <NumberField
            label={t('jobQueue.settings.brakeGuarantee', 'Guaranteed slots under CPU pressure')}
            description={t(
              'jobQueue.settings.brakeGuaranteeDescription',
              'This many heavy commands can always run when memory allows. Memory, disk and swap pressure still stop everything.'
            )}
            value={s.brakeGuaranteeJobs}
            max={32}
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
              'A simple command taking longer than this signals a hang. The queue checks which processes are consuming resources before pausing one.'
            )}
            value={s.brakeStallLatMs}
            max={60000}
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
            max={87600}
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
            max={100}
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
            max={100}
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
            max={3600}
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
            max={100}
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
            max={604800}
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
            max={86400}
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
