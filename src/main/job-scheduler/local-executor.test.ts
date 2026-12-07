import { describe, expect, it } from 'vitest'
import { DEFAULT_SCHEDULER_SETTINGS } from '../../shared/job-scheduler/job-scheduler-types'
import { createLocalExecutor } from './local-executor'

const settings = () => ({
  ...DEFAULT_SCHEDULER_SETTINGS,
  metricsIntervalMs: 20,
  killGraceMs: 200
})
const request = { jobId: 'j', cwd: '/tmp' }

describe('local executor', () => {
  it('returns output, exit code and sampled peak', async () => {
    const executor = createLocalExecutor(settings, 'vps', async () => ({ memoryBytes: 42, cpu: 3 }))
    const outcome = await executor.run(
      { ...request, command: 'echo hi; sleep 0.2; exit 4' },
      new AbortController().signal
    )
    expect(outcome).toMatchObject({ kind: 'exited', exitCode: 4, peakMemoryBytes: 42 })
    expect(outcome.outputTail).toContain('hi')
  })

  it('cancels a running command', async () => {
    const abort = new AbortController()
    const executor = createLocalExecutor(settings, 'vps', async () => null)
    const pending = executor.run({ ...request, command: 'sleep 30' }, abort.signal)
    setTimeout(() => abort.abort(), 50)
    expect((await pending).kind).toBe('cancelled')
  })
})
