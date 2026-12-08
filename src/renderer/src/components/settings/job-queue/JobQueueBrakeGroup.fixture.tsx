import { defineFixture } from '../../../component-fixtures/component-fixture'
import { DEFAULT_SCHEDULER_SETTINGS } from '../../../../../shared/job-scheduler/job-scheduler-types'
import { JobQueueBrakeGroup } from './JobQueueBrakeGroup'

export const brakeOn = defineFixture({
  width: 720,
  render: () => (
    <JobQueueBrakeGroup
      settings={{ ...DEFAULT_SCHEDULER_SETTINGS, projectPriorities: ['orca', 'api'] }}
      onUpdate={() => undefined}
    />
  )
})
