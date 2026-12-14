import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { runProcess } from '@orca/process-host'
import { readParams, vpsHeavyConfigDir } from './vps-heavy-config'

let watching = false

/**
 * Os wrappers e o ls também medem. Só acorda o script quando falta uma amostra.
 * Intervalo: metade da validade do estado ou do tempo para ligar o freio (`brake.sustainS`), no mínimo 1 s.
 */
export async function sampleIfQuiet(script: string, dir: string, nowMs: number): Promise<number> {
  const params = await readParams(dir)
  const ageMs = Number(params['brake.stateMaxAgeS']) * 1000
  const interval = Math.max(1000, Math.min(ageMs / 2, Number(params['brake.sustainS']) * 500))
  const state: unknown = await readFile(path.join(dir, 'brake-state.json'), 'utf8')
    .then((raw) => JSON.parse(raw))
    .catch(() => null)
  const ts = typeof state === 'object' && state && 'ts' in state ? state.ts : null
  const enabled = typeof state === 'object' && state && 'enabled' in state && state.enabled === true
  if (
    enabled === params['brake.enabled'] &&
    (!enabled || (typeof ts === 'number' && ts * 1000 <= nowMs && nowMs - ts * 1000 < interval))
  ) {
    return interval
  }
  await runProcess({
    program: script,
    args: ['brake', 'sample'],
    // Amostra que passa da validade do estado (`brake.stateMaxAgeS`) já não serve.
    timeoutMs: ageMs,
    maxOutputBytes: 65536
  })
  return interval
}

export function watchBrake(script: string): void {
  if (watching) {
    return
  }
  watching = true
  const tick = async (): Promise<void> => {
    const interval = await sampleIfQuiet(script, vpsHeavyConfigDir(), Date.now()).catch(() => null)
    if (interval === null) {
      watching = false
      return
    }
    setTimeout(() => void tick(), interval).unref()
  }
  void tick()
}
