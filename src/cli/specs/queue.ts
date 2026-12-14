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
    path: ['queue', 'lease'],
    summary: 'Wait for a queue slot for a command the caller runs itself',
    usage:
      'orca queue lease --owner-pid <pid> --command <text> [--group <name>] [--priority <n>] [--immediate] [--mac-capable] [--max-jobs <n>] [--max-jobs-file <path>] [--poll-ms <ms>] [--est-samples <n> --est-duration-s <s> --est-memory-mb <mb> --est-cpu <cores> --mac-setup-s <s> --queued-at-ms <ms>]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'owner-pid',
      'command',
      'cwd',
      'group',
      'priority',
      'immediate',
      'mac-capable',
      'max-jobs',
      'max-jobs-file',
      'poll-ms',
      'est-samples',
      'est-duration-s',
      'est-memory-mb',
      'est-cpu',
      'mac-setup-s',
      'queued-at-ms'
    ],
    booleanFlags: ['immediate', 'mac-capable'],
    notes: [
      'Prints one JSON line with the job id and one when the slot is granted. The slot is freed by `queue release` or when the owner process exits.'
    ],
    examples: ['orca queue lease --owner-pid 4242 --command "pnpm test"']
  },
  {
    path: ['queue', 'release'],
    summary: 'Free a granted slot and record how the command ended',
    usage:
      'orca queue release --job <id> [--exit-code <n>] [--peak-mb <mb>] [--cpu <cores>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'job', 'exit-code', 'peak-mb', 'cpu'],
    examples: ['orca queue release --job a1b2c3d4 --exit-code 0']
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
    usage: 'orca queue move --job <id> --to up|down|top|bottom|<position> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'job', 'to'],
    examples: ['orca queue move --job a1b2c3d4 --to top']
  }
]
