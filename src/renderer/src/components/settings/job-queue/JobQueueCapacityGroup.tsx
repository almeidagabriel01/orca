import type {
  HostId,
  SchedulerSettings
} from '../../../../../shared/job-scheduler/job-scheduler-types'
import { useTranslate } from '@/i18n/use-translate'
import { NumberField, SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import { SettingsGroup } from '../section-layout/SettingsGroup'

const GB = 1024 ** 3

type PerHostKey = 'slotsPerHost' | 'concurrencyFloor' | 'concurrencyCeiling' | 'memoryReserveBytes'

/** Máximo automático (padrão) com piso e teto; desligado, o número manual. */
export function JobQueueCapacityGroup({
  settings: s,
  onUpdate
}: {
  settings: SchedulerSettings
  onUpdate: (patch: Partial<SchedulerSettings>) => void
}): React.JSX.Element {
  const t = useTranslate()
  const hostLabel: Record<HostId, string> = {
    vps: t('jobQueue.settings.hostVps', 'VPS'),
    mac: t('jobQueue.settings.hostMac', 'Mac')
  }
  const perHost = (
    key: PerHostKey,
    label: string,
    description: string | undefined,
    unit = 1,
    suffix?: string
  ): React.JSX.Element[] =>
    (['vps', 'mac'] as const).map((host) => (
      <NumberField
        key={`${key}-${host}`}
        label={`${label} · ${hostLabel[host]}`}
        description={host === 'vps' ? description : undefined}
        value={s[key][host] / unit}
        min={unit === 1 ? 1 : 0}
        step={unit === 1 ? 1 : 0.5}
        integer={unit === 1}
        suffix={suffix}
        onChange={(v) => onUpdate({ [key]: { ...s[key], [host]: Math.round(v * unit) } })}
      />
    ))
  const shortLane = [
    [
      'shortLaneSlots',
      t('jobQueue.settings.shortSlots', 'Short command slots'),
      t(
        'jobQueue.settings.shortSlotsDescription',
        'Extra slots for commands learned to be short and light. They start even when the maximum is reached. 0 turns this off.'
      ),
      1,
      undefined
    ],
    [
      'shortLaneMaxMs',
      t('jobQueue.settings.shortMaxDuration', 'Short command: longest duration'),
      undefined,
      1000,
      's'
    ],
    [
      'shortLaneMemoryCapBytes',
      t('jobQueue.settings.shortMaxMemory', 'Short command: memory cap'),
      t(
        'jobQueue.settings.shortMaxMemoryDescription',
        '0 = no cap: a short command starts if its memory fits in the free memory minus the amount kept free below.'
      ),
      GB,
      'GB'
    ],
    [
      'shortLaneReserveBytes',
      t('jobQueue.settings.shortReserve', 'Short command: memory kept free'),
      undefined,
      GB,
      'GB'
    ],
    [
      'shortLaneMinSamples',
      t('jobQueue.settings.shortMinSamples', 'Short command: past runs required'),
      undefined,
      1,
      undefined
    ]
  ] as const
  return (
    <SettingsGroup title={t('jobQueue.settings.capacity', 'Capacity')}>
      <SettingsSwitchRow
        label={t('jobQueue.settings.autoMax', 'Automatic maximum')}
        description={t(
          'jobQueue.settings.autoMaxDescription',
          'Orca raises and lowers how many commands run at once from free memory, CPU and past memory kills. The fields below apply to commands Orca runs itself (orca queue run). Commands run through vps-heavy also need this on, and follow the automatic maximum in All queue parameters.'
        )}
        checked={s.autoConcurrency}
        onChange={() => onUpdate({ autoConcurrency: !s.autoConcurrency })}
      />
      {s.autoConcurrency ? (
        <>
          {perHost(
            'concurrencyFloor',
            t('jobQueue.settings.autoFloor', 'Minimum (auto)'),
            t(
              'jobQueue.settings.autoFloorDescription',
              'Applies to commands Orca runs itself (orca queue run). For vps-heavy commands see All queue parameters, Automatic maximum.'
            )
          )}
          {perHost(
            'concurrencyCeiling',
            t('jobQueue.settings.autoCeiling', 'Maximum (auto)'),
            t(
              'jobQueue.settings.autoCeilingDescription',
              'The automatic maximum never goes past this, for commands Orca runs itself (orca queue run). For vps-heavy commands see All queue parameters, Automatic maximum.'
            )
          )}
        </>
      ) : (
        perHost(
          'slotsPerHost',
          t('jobQueue.settings.slots', 'Slots'),
          t(
            'jobQueue.settings.slotsDescription',
            'Commands that can run at the same time on each host.'
          )
        )
      )}
      {perHost(
        'memoryReserveBytes',
        t('jobQueue.settings.reserve', 'Memory reserve'),
        t(
          'jobQueue.settings.reserveDescription',
          'Free memory kept untouched on each host before a command is admitted.'
        ),
        GB,
        'GB'
      )}
      {shortLane.map(([key, label, description, unit, suffix]) => (
        <NumberField
          key={key}
          label={label}
          description={description}
          value={s[key] / unit}
          min={key === 'shortLaneMinSamples' || key === 'shortLaneMaxMs' ? 1 : 0}
          max={key === 'shortLaneSlots' ? 16 : undefined}
          step={unit === GB ? 0.5 : 1}
          integer={unit !== GB}
          suffix={suffix}
          onChange={(v) => onUpdate({ [key]: Math.round(v * unit) })}
        />
      ))}
    </SettingsGroup>
  )
}
