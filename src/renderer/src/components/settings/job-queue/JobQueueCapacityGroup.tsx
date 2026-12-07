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
  return (
    <SettingsGroup title={t('jobQueue.settings.capacity', 'Capacity')}>
      <SettingsSwitchRow
        label={t('jobQueue.settings.autoMax', 'Automatic maximum')}
        description={t(
          'jobQueue.settings.autoMaxDescription',
          'Orca raises and lowers how many commands run at once from free memory, CPU and past memory kills.'
        )}
        checked={s.autoConcurrency}
        onChange={() => onUpdate({ autoConcurrency: !s.autoConcurrency })}
      />
      {s.autoConcurrency ? (
        <>
          {perHost(
            'concurrencyFloor',
            t('jobQueue.settings.autoFloor', 'Minimum (auto)'),
            undefined
          )}
          {perHost(
            'concurrencyCeiling',
            t('jobQueue.settings.autoCeiling', 'Maximum (auto)'),
            t(
              'jobQueue.settings.autoCeilingDescription',
              'The automatic maximum never goes past this.'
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
    </SettingsGroup>
  )
}
