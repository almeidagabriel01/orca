import { runProcess } from '@orca/process-host'
import type { Executor } from './executor-types'
import type { ExecutionSettings } from './execution-settings'
import { readDarwinProcessFootprints } from '../memory/darwin-process-footprint'
import { PS_ARGS, parsePs, treeUsage, withFootprints } from './process-metrics'
import { runSpawned, type Usage } from './spawn-job'

async function localSample(pid: number): Promise<Usage | null> {
  if (process.platform === 'win32') {
    return null
  }
  const [result, footprints] = await Promise.all([
    runProcess({ program: 'ps', args: PS_ARGS, maxOutputBytes: 16 * 1024 * 1024 }),
    process.platform === 'darwin' ? readDarwinProcessFootprints() : null
  ])
  return result.code === 0
    ? treeUsage(withFootprints(parsePs(result.stdout), footprints), pid)
    : null
}

/** Executor da máquina onde o Orca roda (a VPS, ou o próprio Mac quando o Orca roda lá). */
export function createLocalExecutor(
  getSettings: () => ExecutionSettings,
  host: 'vps' | 'mac' = 'vps',
  sample: (pid: number) => Promise<Usage | null> = localSample
): Executor {
  return {
    host,
    isReachable: async () => true,
    run: (request, signal) => {
      const settings = getSettings()
      return runSpawned(
        { file: settings.shell, args: ['-lc', request.command], cwd: request.cwd, detached: true },
        { signal, settings, sample }
      )
    }
  }
}
