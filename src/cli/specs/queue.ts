import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

export const QUEUE_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['queue', 'run'],
    argumentMode: 'passthrough',
    summary: 'Run a heavy command through the Orca job queue and wait for it',
    usage:
      'orca queue run [--host auto|vps|mac] [--priority <n>] [--cwd <dir>] [--json] -- <command...>',
    allowedFlags: [...GLOBAL_FLAGS, 'host', 'priority', 'cwd'],
    notes: [
      'Exits with the command exit code. If the Mac drops mid-run, the job returns to the queue and runs on the VPS.'
    ],
    examples: ['orca queue run -- pnpm test', 'orca queue run --host vps -- pnpm build']
  },
  {
    path: ['queue', 'ls'],
    summary: 'List queued, running and finished jobs',
    usage: 'orca queue ls [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    examples: ['orca queue ls']
  },
  {
    path: ['queue', 'cancel'],
    summary: 'Cancel a waiting or running job',
    usage: 'orca queue cancel --job <id> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'job'],
    examples: ['orca queue cancel --job a1b2c3d4']
  },
  {
    path: ['queue', 'move'],
    summary: 'Reorder a waiting job',
    usage: 'orca queue move --job <id> --to up|down|top|bottom [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'job', 'to'],
    examples: ['orca queue move --job a1b2c3d4 --to top']
  }
]
