import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import {
  effectiveParams,
  type ParamGroupId
} from '../../../../../shared/job-scheduler/vps-heavy-params'
import { JobQueueParamsGroup } from './JobQueueParamsGroup'
import { useQueueParams } from './use-queue-params'

const store = { settings: { ...getDefaultSettings('/Users/test'), uiLanguage: 'pt' as const } }
const HOST = { platform: 'linux', cpus: 16 }
const VALUES = effectiveParams(
  {
    autoMax: true,
    minJobs: 6,
    tune: { headS: 120, shortReserveMB: 2048 },
    brake: { cpuAlone: false }
  },
  HOST
)

function Group({ open }: { open: ParamGroupId[] }): React.JSX.Element {
  const params = useQueueParams(VALUES)
  return (
    <div className="settings-view-shell px-8">
      <JobQueueParamsGroup params={params} memoryReserveMB={2048} defaultOpen openGroups={open} />
    </div>
  )
}

export const autoMaxAndAdmission = defineFixture({
  store,
  width: 784,
  render: () => <Group open={['autoMax', 'admission']} />
})

export const allCollapsed = defineFixture({ store, width: 784, render: () => <Group open={[]} /> })

export const estimates = defineFixture({
  store,
  width: 784,
  render: () => <Group open={['estimate', 'shortLane', 'learning']} />
})
export const host = defineFixture({
  store,
  width: 784,
  render: () => <Group open={['mac', 'orca']} />
})
export const pressure = defineFixture({
  store,
  width: 784,
  render: () => <Group open={['brake', 'stall', 'outside', 'logs']} />
})
