import { describe, expect, it } from 'vitest'
import { parseArgs, validateCommandAndFlags } from '../arguments/args'
import { QUEUE_COMMAND_SPECS } from '../specs/queue'
import { parseQueueRunArgs } from './queue'

describe('queue run arguments', () => {
  it('parses queue run args after --', () => {
    expect(
      parseQueueRunArgs(['queue', 'run', '--host', 'vps', '--', 'pnpm', 'test'], '/c')
    ).toMatchObject({
      command: 'pnpm test',
      host: 'vps',
      cwd: '/c'
    })
    expect(() => parseQueueRunArgs(['queue', 'run', 'pnpm'], '/c')).toThrow()
    const argv = ['queue', 'run', '--cwd', '/x', '--', 'pnpm', '--version']
    const parsed = parseArgs(argv, [['queue', 'run']], QUEUE_COMMAND_SPECS)
    expect([...parsed.flags]).toEqual([['cwd', '/x']])
    expect(() => validateCommandAndFlags(QUEUE_COMMAND_SPECS, parsed)).not.toThrow()
  })
})
