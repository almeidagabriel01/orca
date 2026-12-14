import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_SCHEDULER_SETTINGS,
  type HostCapacity,
  type HostId,
  type SchedulerSettings
} from '../../shared/job-scheduler/job-scheduler-types'
import type { ExecOutcome, Executor } from './executor-types'
import { createJobHistoryStore } from './job-history-store'
import { parseQueueRunArgs } from '../../cli/queue/queue'
import { createRemoteExecutor } from './remote-executor'
import type { MacProbe } from './mac-probe'
import { createQueueService } from './queue-service'

const done: ExecOutcome = {
  kind: 'exited',
  exitCode: 0,
  signal: null,
  durationMs: 5,
  outputTail: '',
  peakMemoryBytes: 10,
  peakCpu: 1,
  meanCpu: 1
}

const capacity = (host: HostId, reachable: boolean, s: SchedulerSettings): HostCapacity => ({
  host,
  reachable,
  slots: s.slotsPerHost[host],
  freeMemoryBytes: 64 * 1024 ** 3,
  cpuLoad: 0.1
})

const dirs: string[] = []
afterEach(() => {
  vi.unstubAllEnvs()
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function setup(probe?: MacProbe) {
  const dir = mkdtempSync(join(tmpdir(), 'queue-'))
  dirs.push(dir)
  const settings: SchedulerSettings = {
    ...DEFAULT_SCHEDULER_SETTINGS,
    macAlias: 'mac-fake',
    offloadEnabled: true,
    slotsPerHost: { vps: 1, mac: 1 },
    offloadRules: { allow: ['^pnpm\\b'], deny: [] },
    autoConcurrency: false,
    seedHistoryPath: ''
  }
  const ran: string[] = []
  const vps: Executor = {
    host: 'vps',
    isReachable: async () => true,
    run: async (req) => {
      ran.push(req.command)
      return done
    }
  }
  const mac = createRemoteExecutor(
    () => settings,
    async () => ({ code: 0, stdout: '' }),
    probe
  )
  const service = createQueueService({
    scheduler: () => settings,
    executors: { vps, mac },
    hostCapacity: capacity,
    history: createJobHistoryStore({ storageDir: () => dir, getSettings: () => settings })
  })
  return { service, ran, dir }
}

const input = parseQueueRunArgs(['queue', 'run', '--host', 'mac', '--', 'pnpm', 'a'], '/r')

describe('Mac project admission', () => {
  it.each(['queue run', 'run now', 'automatic'])(
    'keeps %s on the VPS without a clone',
    async (mode) => {
      const { service, ran } = setup(async () => null)
      const job = service.submit({ ...input, host: mode === 'automatic' ? 'auto' : 'mac' })
      if (mode === 'run now') {
        service.runNow(job.id)
      }
      if (mode === 'automatic') {
        service.submit({ command: 'supabase start', cwd: '/r' })
      }
      await service.wait(job.id)
      expect(service.get(job.id)).toMatchObject({ status: 'done', host: 'vps', hostPref: 'vps' })
      expect(ran.filter((command) => command === 'pnpm a')).toHaveLength(1)
    }
  )

  const fixture = process.env.ORCA_TEST_MAC_FIXTURE
  it.runIf(fixture)('queue run stays local with the real script and no clone', async () => {
    if (!fixture) {
      throw new Error('Missing Mac fixture')
    }
    vi.stubEnv('PATH', `${fixture}/home/.local/bin:/usr/bin:/bin`)
    vi.stubEnv('HOME', join(fixture, 'home'))
    vi.stubEnv('HEAVY_STATE_DIR', join(fixture, 'home/.cache/vps-heavy'))
    const { service, ran } = setup()
    const job = service.submit({ ...input, cwd: join(fixture, 'work/repo/sub') })
    await service.wait(job.id)
    expect(service.get(job.id)).toMatchObject({ status: 'done', host: 'vps', hostPref: 'vps' })
    expect(ran).toEqual(['pnpm a'])
  })

  it('preserves cancellation during project lookup', async () => {
    const { service, ran } = setup(async () => {
      service.cancel(job.id)
      return null
    })
    const job = service.submit(input)
    await service.wait(job.id)
    expect(service.get(job.id)?.status).toBe('cancelled')
    expect(ran).toEqual([])
  })

  it.skipIf(process.platform === 'win32')(
    'starts SSH only for the verified alias, in the Mac path the probe found',
    async () => {
      const { service, dir } = setup()
      vi.stubEnv('PATH', `${dir}:/usr/bin:/bin`)
      vi.stubEnv('HEAVY_STATE_DIR', dir)
      writeFileSync(
        join(dir, 'heavy'),
        `#!/bin/sh
[ "$1" = mac-probe ] && [ "$2" = /r ] || exit 2
echo '{"peer":"mac-fake","clone":"/Users/g/DEV/r","cwd":"/Users/g/DEV/r"}'
`,
        { mode: 0o755 }
      )
      writeFileSync(
        join(dir, 'ssh'),
        `#!/bin/sh
case "$*" in *"mac-fake cd '/Users/g/DEV/r'"*) echo __ORCA_PID__42; echo __ORCA_EXIT__0;; esac
`,
        { mode: 0o755 }
      )
      const job = service.submit(input)
      await service.wait(job.id)
      expect(service.get(job.id)).toMatchObject({ status: 'done', host: 'mac' })
    }
  )
})
