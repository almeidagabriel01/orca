import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Repo } from '#shared/repository/repo-types'
import {
  findHeavyQueueScript,
  scriptSupportsStop,
  attributeHeavyQueueWorkspaces,
  parseHeavyQueueListing,
  readHeavyCommandQueue
} from './host-heavy-command-queue'
import { preferControlledQueue } from '../memory/heavy-queue-keep-controlled'
import type { MemorySnapshotStore } from '../memory/memory-snapshot-buckets'

let home: string

beforeEach(async () => {
  home = await mkdtemp(path.join(os.tmpdir(), 'heavy-queue-'))
})

afterEach(async () => {
  await rm(home, { recursive: true, force: true })
})

async function writeJob(name: string, body: string): Promise<void> {
  const dir = path.join(home, '.cache', 'vps-heavy', 'jobs')
  await mkdir(dir, { recursive: true })
  await writeFile(path.join(dir, name), body)
}

describe('readHeavyCommandQueue', () => {
  it('reports no queue on a host with neither the script nor its jobs', async () => {
    await expect(
      readHeavyCommandQueue({ home, pathEnv: '', platform: 'linux' })
    ).resolves.toBeNull()
  })

  it('drops dead and malformed job files and reads the slot count', async () => {
    await writeJob(
      '11.json',
      '{"pid": 11, "status": "running", "slot": 2, "queuedAt": 100, "startedAt": 130, "cwd": "/w/a", "command": "pnpm build"}'
    )
    await writeJob(
      '12.json',
      '{"pid": 12, "status": "waiting", "slot": 0, "queuedAt": 120, "startedAt": null, "cwd": "/w/b", "command": "pnpm test"}'
    )
    await writeJob('13.json', '{"pid": 13, "status": "running"')
    await writeJob(
      '14.json.tmp',
      '{"pid": 14, "status": "waiting", "queuedAt": 1, "cwd": "/", "command": "x"}'
    )
    await mkdir(path.join(home, '.config', 'vps-heavy'), { recursive: true })
    await writeFile(path.join(home, '.config', 'vps-heavy', 'slots'), '2\n')

    const queue = await readHeavyCommandQueue({
      home,
      pathEnv: '',
      platform: 'darwin',
      isAlive: (pid) => pid === 11
    })

    expect(queue?.slots).toBe(2)
    expect(queue?.controls).toBe(false)
    expect(queue?.jobs).toEqual([
      {
        pid: 11,
        status: 'running',
        slot: 2,
        position: null,
        ordered: false,
        direct: false,
        extra: false,
        queuedAt: 100_000,
        startedAt: 130_000,
        cwd: '/w/a',
        command: 'pnpm build'
      }
    ])
  })

  it.skipIf(process.platform === 'win32')(
    "parses the script's listing, including direct flock holders",
    async () => {
      const bin = path.join(home, 'bin')
      await mkdir(bin)
      const listing = JSON.stringify([
        {
          pid: 21,
          status: 'running',
          slot: 1,
          queuedAt: 50,
          startedAt: null,
          cwd: '/w',
          command: 'tsc'
        },
        {
          pid: 22,
          status: 'waiting',
          slot: 0,
          queuedAt: 60,
          startedAt: null,
          cwd: '/w',
          command: 'vitest run'
        },
        { pid: 'x', status: 'waiting', queuedAt: 70, cwd: '/w', command: 'bad' }
      ])
      await writeFile(path.join(bin, 'heavy'), `#!/bin/sh\necho '${listing}'\n`)
      await chmod(path.join(bin, 'heavy'), 0o755)

      // macOS runs the script's own listing too.
      const queue = await readHeavyCommandQueue({ home, pathEnv: bin, platform: 'darwin' })

      expect(queue?.slots).toBe(1)
      expect(
        queue?.jobs.map(({ pid, status, slot, queuedAt, startedAt }) => ({
          pid,
          status,
          slot,
          queuedAt,
          startedAt
        }))
      ).toEqual([
        { pid: 21, status: 'running', slot: 1, queuedAt: 50_000, startedAt: null },
        { pid: 22, status: 'waiting', slot: null, queuedAt: 60_000, startedAt: null }
      ])
    }
  )
})

describe('findHeavyQueueScript', () => {
  it.skipIf(process.platform === 'win32')(
    'prefers `heavy` over `vps-heavy` and finds ~/.local/bin outside PATH',
    async () => {
      const bin = path.join(home, '.local', 'bin')
      await mkdir(bin, { recursive: true })
      for (const name of ['vps-heavy', 'heavy']) {
        await writeFile(path.join(bin, name), '#!/bin/sh\n')
        await chmod(path.join(bin, name), 0o755)
      }
      await expect(findHeavyQueueScript(home, '/usr/bin')).resolves.toBe(path.join(bin, 'heavy'))
    }
  )
})

describe('scriptSupportsStop', () => {
  it('reads it from the script, so an older vps-heavy keeps Stop off', async () => {
    const script = path.join(home, 'vps-heavy')
    await writeFile(script, '#!/bin/sh\n# vps-heavy cancel <pid>\n')
    await expect(scriptSupportsStop(script)).resolves.toBe(false)
    await writeFile(script, '#!/bin/sh\n# vps-heavy stop <pid>   para um job\n')
    await expect(scriptSupportsStop(script)).resolves.toBe(true)
    await writeFile(script, '#!/bin/sh\n# heavy stop <pid>\n')
    await expect(scriptSupportsStop(script)).resolves.toBe(true)
    await expect(scriptSupportsStop(path.join(home, 'missing'))).resolves.toBe(false)
  })
})

describe('parseHeavyQueueListing', () => {
  it('reads version 2 listings with slots, order and controls, and version 1 lists without', () => {
    const v2 = parseHeavyQueueListing({
      version: 2,
      slots: 3,
      jobs: [
        {
          pid: 5,
          status: 'running',
          slot: null,
          extra: true,
          queuedAt: 1,
          startedAt: 2,
          cwd: '/',
          command: 'a'
        },
        {
          pid: 6,
          status: 'waiting',
          slot: 0,
          position: 1,
          ordered: true,
          direct: false,
          queuedAt: 3,
          startedAt: null,
          cwd: '/',
          command: 'b'
        },
        {
          pid: 7,
          status: 'waiting',
          slot: null,
          position: null,
          direct: true,
          queuedAt: 4,
          startedAt: null,
          cwd: '/',
          command: 'c'
        }
      ]
    })
    expect(v2?.controls).toBe(true)
    expect(v2?.slots).toBe(3)
    expect(
      v2?.jobs.map(({ pid, slot, position, ordered, direct, extra }) => ({
        pid,
        slot,
        position,
        ordered,
        direct,
        extra
      }))
    ).toEqual([
      { pid: 5, slot: null, position: null, ordered: false, direct: false, extra: true },
      { pid: 6, slot: null, position: 1, ordered: true, direct: false, extra: false },
      { pid: 7, slot: null, position: null, ordered: false, direct: true, extra: false }
    ])
    expect(parseHeavyQueueListing([])).toEqual({ jobs: [], slots: null, controls: false })
    expect(parseHeavyQueueListing({ version: 1, jobs: [] })).toBeNull()
  })

  it('reads move-host fields bounded, and drops what does not fit', () => {
    const job = { queuedAt: 1, startedAt: null, cwd: '/r', command: 'x' }
    const listing = parseHeavyQueueListing({
      version: 2,
      slots: 1,
      hostname: 'vps',
      features: ['move-host'],
      peers: [
        { name: 'mac', alias: 'mac', hostname: null },
        { name: 'bad' },
        { name: 'x'.repeat(300), alias: 'y' }
      ],
      jobs: [
        {
          ...job,
          pid: 1,
          status: 'moved',
          position: 2,
          argv: ['pnpm', 'test'],
          movedTo: { peer: 'mac', alias: 'mac', hostname: 'Mac.local' }
        },
        { ...job, pid: 2, status: 'waiting', argv: ['ok', 3], group: 'itest', movedFrom: 'mac' },
        { ...job, pid: 3, status: 'gone' }
      ]
    })
    expect(listing?.hostname).toBe('vps')
    expect(listing?.canMoveHost).toBe(true)
    expect(listing?.peers).toEqual([{ name: 'mac', alias: 'mac', hostname: null }])
    expect(listing?.jobs).toMatchObject([
      {
        pid: 1,
        status: 'moved',
        position: null,
        argv: ['pnpm', 'test'],
        movedTo: { peer: 'mac', alias: 'mac', hostname: 'Mac.local' }
      },
      { pid: 2, status: 'waiting', group: 'itest', movedFrom: 'mac' }
    ])
    expect(listing?.jobs[1]?.argv).toBeUndefined()
    expect(parseHeavyQueueListing({ version: 2, jobs: [] })?.canMoveHost).toBeUndefined()
  })

  it('reads admission fields by status, and drops unknown codes and malformed sizes', () => {
    const job = { queuedAt: 1, startedAt: 2, cwd: '/r', command: 'x' }
    const listing = parseHeavyQueueListing({
      version: 2,
      slots: 2,
      capacity: {
        memAvailMB: 4300,
        marginMB: 1024,
        reservedMB: 0,
        cpuBusy: 3.1,
        ncpu: 8,
        maxCpu: 7,
        cap: 4
      },
      jobs: [
        {
          ...job,
          pid: 1,
          status: 'running',
          slot: 1,
          idle: true,
          etaS: 240,
          rssMB: 512,
          cpuNow: 1.5,
          wait: { code: 'cpu' },
          estimate: { memMB: 900, cpu: 2, durationS: 60, samples: 3 }
        },
        {
          ...job,
          pid: 2,
          status: 'waiting',
          idle: true,
          dedupeOf: 1,
          reason: 'r'.repeat(1000),
          wait: { code: 'memory', needMB: 3200, freeMB: -300, load: -1, pid: 'x' },
          estimate: { memMB: 900, cpu: -1, durationS: 60, samples: 0 }
        },
        { ...job, pid: 3, status: 'waiting', wait: { code: 'nope' }, etaS: 1.5 }
      ]
    })
    expect(listing?.capacity).toEqual({
      memAvailMB: 4300,
      marginMB: 1024,
      reservedMB: 0,
      cpuBusy: 3.1,
      ncpu: 8,
      maxCpu: 7,
      cap: 4
    })
    const [running, waiting, unknown] = listing?.jobs ?? []
    expect(running).toMatchObject({
      idle: true,
      etaS: 240,
      cpu: 150,
      memory: 512 * 1024 * 1024,
      estimate: { memMB: 900, cpu: 2, durationS: 60, samples: 3 }
    })
    expect(running?.wait).toBeUndefined()
    expect(waiting).toMatchObject({ dedupeOf: 1 })
    expect(waiting?.wait).toEqual({ code: 'memory', needMB: 3200, freeMB: 0 })
    expect(waiting?.reason).toHaveLength(256)
    expect(waiting?.idle).toBeUndefined()
    expect(waiting?.estimate).toBeUndefined()
    expect(unknown?.wait).toBeUndefined()
    expect(unknown?.etaS).toBeUndefined()
    expect(
      parseHeavyQueueListing({ version: 2, jobs: [], capacity: { cap: 1 } })?.capacity
    ).toBeUndefined()
  })
})

describe('attributeHeavyQueueWorkspaces', () => {
  it("names the deepest local workspace holding a job's cwd", () => {
    const repo = (id: string, repoPath: string, extra: Partial<Repo> = {}): Repo => ({
      id,
      path: repoPath,
      displayName: id,
      badgeColor: '#fff',
      addedAt: 1,
      ...extra
    })
    const repos = [repo('app', '/w/app'), repo('far', '/w/far', { executionHostId: 'runtime:vps' })]
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: attribution reads only the store members stubbed here.
    const store = {
      getRepos: () => repos,
      getRepo: (id: string) => repos.find((r) => r.id === id),
      getWorktreeMeta: (id: string) =>
        id === 'app::/w/app/trees/fix' ? { displayName: 'fix' } : undefined,
      getAllWorktreeMetaForHost: () => ({ 'app::/w/app/trees/fix': { displayName: 'fix' } }),
      getFolderWorkspaces: () => []
    } as unknown as MemorySnapshotStore
    const job = (cwd: string) => ({
      pid: 1,
      status: 'waiting' as const,
      slot: null,
      position: 1,
      ordered: true,
      direct: false,
      extra: false,
      queuedAt: 0,
      startedAt: null,
      cwd,
      command: 'x'
    })

    const { jobs } = attributeHeavyQueueWorkspaces(
      {
        readAt: 0,
        slots: 1,
        controls: false,
        jobs: [job('/w/app/trees/fix/src'), job('/w/app'), job('/w/far'), job('/w/apple')]
      },
      store
    )

    expect(jobs.map((j) => j.workspace ?? null)).toEqual([
      { worktreeId: 'app::/w/app/trees/fix', worktreeName: 'fix', repoName: 'app' },
      { worktreeId: 'app::/w/app', worktreeName: 'app', repoName: 'app' },
      null,
      null
    ])
  })
})

describe('slow queue script', () => {
  it.skipIf(process.platform === 'win32')(
    'keeps controls when the script answers after more than 5 s',
    async () => {
      const bin = path.join(home, '.local', 'bin')
      await mkdir(bin, { recursive: true })
      await writeFile(
        path.join(bin, 'heavy'),
        `#!/bin/sh\nsleep 6\necho '{"version":2,"slots":1,"jobs":[]}'\n`
      )
      await chmod(path.join(bin, 'heavy'), 0o755)
      const queue = await readHeavyCommandQueue({
        home,
        pathEnv: '/bin:/usr/bin',
        platform: 'linux'
      })
      expect(queue?.controls).toBe(true)
    },
    15_000
  )

  it('keeps the last controllable listing over the job-file fallback', () => {
    const good = { readAt: 1_000, slots: 1, controls: true, jobs: [] }
    const degraded = { ...good, readAt: 2_000, controls: false }
    expect(preferControlledQueue(degraded, good, 2_000)).toBe(good)
    expect(preferControlledQueue(degraded, good, 200_000)).toBe(degraded)
    expect(preferControlledQueue(degraded, null, 2_000)).toBe(degraded)
    expect(preferControlledQueue(null, good, 2_000)).toBeNull()
  })
})
