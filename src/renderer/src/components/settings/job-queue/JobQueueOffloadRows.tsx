import React from 'react'
import { useQueueOffload } from '@/components/status-bar/resources/popover/queue-offload-state'
import { useTranslate } from '@/i18n/use-translate'
import { translateLocalExecutionHostLabel } from '@/runtime/hosts/display/execution-host-label'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { SettingsSwitchRow } from '../form-controls/SettingsFormControls'

function OffloadRow({ hostId, name }: { hostId: string; name: string }): React.JSX.Element | null {
  const t = useTranslate()
  const offload = useQueueOffload(hostId)
  // A paired computer is listed only once it has answered; an unreachable or older one is not.
  if (!offload.visible || (hostId !== 'local' && !offload.answered)) {
    return null
  }
  return (
    <SettingsSwitchRow
      label={t('jobQueue.settings.offloadFor', 'Offload to the Mac: {{value0}}', { value0: name })}
      description={t(
        'jobQueue.settings.offloadDescription',
        'Lets the queue send commands to the Mac when the VPS is busy. The queue learns on its own which ones work there.'
      )}
      checked={offload.checked}
      disabled={offload.saving || offload.disabled}
      onChange={() => offload.toggle(!offload.checked)}
    />
  )
}

/** One "Offload to the Mac" switch per computer: this one and each paired runtime. */
export function JobQueueOffloadRows(): React.JSX.Element {
  const t = useTranslate()
  const environments = useAppStoreKey('runtimeEnvironments')
  return (
    <>
      <OffloadRow hostId="local" name={translateLocalExecutionHostLabel(undefined, t)} />
      {environments.map((environment) => (
        <OffloadRow key={environment.id} hostId={environment.id} name={environment.name} />
      ))}
    </>
  )
}
