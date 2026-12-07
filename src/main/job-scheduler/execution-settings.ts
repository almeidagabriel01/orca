import type { SchedulerSettings } from '../../shared/job-scheduler/job-scheduler-types'

/** O que os executores leem; vem das configurações a cada uso. */
export type ExecutionSettings = Pick<
  SchedulerSettings,
  | 'macAlias'
  | 'macReachTimeoutMs'
  | 'macProbeCacheMs'
  | 'metricsIntervalMs'
  | 'killGraceMs'
  | 'maxOutputBytes'
  | 'shell'
>
