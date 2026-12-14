import type { CommandHandler } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import type { Plan } from '../../shared/job-scheduler/job-scheduler-types'
import type { QueueJob } from '../../shared/job-scheduler/queue-job-types'

type JobReply = { job: QueueJob }

const invalid = (message: string): RuntimeClientError =>
  new RuntimeClientError('invalid_argument', message)

/** `orca queue run [--host auto|vps|mac] [--priority n] [--cwd dir] -- <cmd...>` */
export function parseQueueRunArgs(rawArgs: readonly string[], defaultCwd: string) {
  const start = rawArgs.indexOf('run')
  const args = rawArgs.slice(start + 1)
  const separator = args.indexOf('--')
  if (separator === -1 || separator === args.length - 1) {
    throw invalid(
      'Usage: orca queue run [--host auto|vps|mac] [--priority <n>] [--cwd <dir>] -- <command...>'
    )
  }
  const options = args.slice(0, separator)
  const value = (flag: string): string | undefined => {
    const index = options.indexOf(`--${flag}`)
    return index === -1 ? undefined : options[index + 1]
  }
  const host = value('host') ?? 'auto'
  if (host !== 'auto' && host !== 'vps' && host !== 'mac') {
    throw invalid('--host expects auto, vps or mac')
  }
  const priority = value('priority')
  if (priority !== undefined && !Number.isInteger(Number(priority))) {
    throw invalid('--priority expects an integer')
  }
  return {
    command: args.slice(separator + 1).join(' '),
    cwd: value('cwd') ?? defaultCwd,
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the value was checked against the three hosts above.
    host: host as 'auto' | 'vps' | 'mac',
    ...(priority !== undefined ? { priority: Number(priority) } : {}),
    json: options.includes('--json')
  }
}

const formatJob = (job: QueueJob): string =>
  [
    job.id.padEnd(9),
    job.status.padEnd(10),
    (job.host ?? '-').padEnd(4),
    `p${job.priority}`.padEnd(5),
    job.command.slice(0, 80)
  ].join(' ')

function requireJobId(flags: Map<string, string | boolean>): string {
  const id = flags.get('job')
  if (typeof id !== 'string' || !id) {
    throw invalid('Missing job id')
  }
  return id
}

export const QUEUE_HANDLERS: Record<string, CommandHandler> = {
  'queue run': async ({ client, rawArgs, cwd }) => {
    const { json, ...input } = parseQueueRunArgs(rawArgs ?? [], cwd)
    const submitted = await client.call<JobReply>('queue.submit', input)
    // Espera por rodadas curtas: cada chamada fica abaixo do tempo limite do RPC.
    let job = submitted.result.job
    while (job.finishedAtMs === null) {
      job = (await client.call<JobReply>('queue.wait', { jobId: job.id, timeoutMs: 30_000 })).result
        .job
    }
    if (json) {
      console.log(JSON.stringify(job, null, 2))
    } else {
      process.stdout.write(job.outputTail)
    }
    process.exitCode = job.status === 'done' ? 0 : (job.exitCode ?? 1)
  },
  'queue lease': async ({ client, flags, cwd }) => {
    const text = (name: string): string | undefined => {
      const value = flags.get(name)
      return typeof value === 'string' ? value : undefined
    }
    const command = text('command')
    const ownerPid = Number(text('owner-pid'))
    if (!command || !Number.isInteger(ownerPid)) {
      throw invalid('Usage: orca queue lease --owner-pid <pid> --command <text>')
    }
    const group = text('group')
    const maxJobs = Number(text('max-jobs') ?? 0)
    const maxJobsFile = text('max-jobs-file')
    const amount = (name: string): number => Math.max(0, Number(text(name) ?? 0) || 0)
    const samples = Math.round(amount('est-samples'))
    const estimate = {
      durationMs: Math.round(amount('est-duration-s') * 1000),
      memoryBytes: Math.round(amount('est-memory-mb') * 1024 * 1024),
      cpu: amount('est-cpu'),
      samples,
      ...(text('mac-setup-s') ? { macSetupMs: Math.round(amount('mac-setup-s') * 1000) } : {})
    }
    let { job } = (
      await client.call<JobReply>('queue.lease', {
        command,
        cwd: text('cwd') ?? cwd,
        priority: Number(text('priority') ?? 0),
        lease: {
          ownerPid,
          ...(group ? { group } : {}),
          ...(maxJobs ? { maxJobs } : {}),
          ...(maxJobsFile ? { maxJobsFile } : {}),
          ...(flags.has('immediate') ? { immediate: true } : {}),
          ...(flags.has('mac-capable') ? { macCapable: true } : {}),
          ...(text('queued-at-ms') ? { queuedAtMs: Math.round(amount('queued-at-ms')) } : {}),
          ...(samples ? { estimate } : {})
        }
      })
    ).result
    console.log(JSON.stringify({ id: job.id, status: job.status }))
    const pollMs = Number(text('poll-ms') ?? 1000)
    while (job.status === 'waiting') {
      // `queue.wait` só acorda no fim do job; a concessão se vê por consulta curta.
      await new Promise((resolve) => setTimeout(resolve, pollMs))
      job = (await client.call<JobReply>('queue.get', { jobId: job.id })).result.job
    }
    console.log(
      JSON.stringify({ id: job.id, status: job.status, host: job.host, short: job.short === true })
    )
    process.exitCode = job.status === 'running' ? 0 : 1
  },
  'queue release': async ({ client, flags, json }) => {
    const peakMb = Number(flags.get('peak-mb') ?? 0)
    const response = await client.call<{ ok: boolean }>('queue.release', {
      jobId: requireJobId(flags),
      ...(flags.has('exit-code') ? { exitCode: Number(flags.get('exit-code')) } : {}),
      peakMemoryBytes: Math.round(peakMb * 1024 * 1024),
      ...(flags.has('cpu') ? { meanCpu: Math.max(0, Number(flags.get('cpu')) || 0) } : {})
    })
    printResult(response, json, ({ ok }) => (ok ? 'Released.' : 'Nothing to release.'))
  },
  'queue ls': async ({ client, json }) => {
    const response = await client.call<{
      jobs: QueueJob[]
      plan?: Plan
      autoMax?: number | null
    }>('queue.list')
    printResult(response, json, ({ jobs, autoMax }) =>
      [
        jobs.length ? jobs.map(formatJob).join('\n') : 'Queue is empty.',
        ...(autoMax ? [`Automatic maximum: ${autoMax}`] : [])
      ].join('\n')
    )
  },
  'queue cancel': async ({ client, flags, json }) => {
    const response = await client.call<{ ok: boolean }>('queue.cancel', {
      jobId: requireJobId(flags)
    })
    printResult(response, json, ({ ok }) => (ok ? 'Cancelled.' : 'Nothing to cancel.'))
  },
  'queue move': async ({ client, flags, json }) => {
    const raw = flags.get('to')
    const place = typeof raw === 'string' && /^[1-9]\d{0,3}$/.test(raw) ? Number(raw) - 1 : null
    const to = place ?? raw
    if (typeof to !== 'number' && to !== 'up' && to !== 'down' && to !== 'top' && to !== 'bottom') {
      throw invalid('--to expects up, down, top, bottom or a position starting at 1')
    }
    const response = await client.call<{ ok: boolean }>('queue.move', {
      jobId: requireJobId(flags),
      to
    })
    printResult(response, json, ({ ok }) => (ok ? 'Moved.' : 'Job is not waiting.'))
  }
}
