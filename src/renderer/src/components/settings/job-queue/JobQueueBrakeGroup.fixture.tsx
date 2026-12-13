import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { DEFAULT_SCHEDULER_SETTINGS } from '../../../../../shared/job-scheduler/job-scheduler-types'
import { effectiveParams } from '../../../../../shared/job-scheduler/vps-heavy-params'
import { JobQueueBrakeGroup } from './JobQueueBrakeGroup'
import { useQueueParams } from './use-queue-params'

const store = { settings: { ...getDefaultSettings('/Users/test'), uiLanguage: 'pt' as const } }
const HOST = { platform: 'linux', cpus: 16 }
const CPU_OFF = effectiveParams({}, HOST)
const CPU_ON = effectiveParams({ brake: { cpuAlone: true } }, HOST)

function Brake({ values }: { values: typeof CPU_OFF }): React.JSX.Element {
  const params = useQueueParams(values)
  return (
    <JobQueueBrakeGroup
      settings={{ ...DEFAULT_SCHEDULER_SETTINGS, projectPriorities: ['orca', 'api'] }}
      onUpdate={() => undefined}
      params={params}
    />
  )
}

/** Padrão: a CPU não freia sozinha, então os 3 limites do freio de CPU ficam escondidos. */
export const cpuAloneOff = defineFixture({
  store,
  width: 720,
  render: () => <Brake values={CPU_OFF} />
})
export const cpuAloneOn = defineFixture({
  store,
  width: 720,
  render: () => <Brake values={CPU_ON} />
})

export const brakeOn = defineFixture({
  store,
  width: 720,
  render: () => (
    <JobQueueBrakeGroup
      settings={{ ...DEFAULT_SCHEDULER_SETTINGS, projectPriorities: ['orca', 'api'] }}
      onUpdate={() => undefined}
    />
  )
})
