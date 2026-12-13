// Sonda do clone no Mac: `vps-heavy mac-probe <cwd>`. O job nativo só vai ao Mac se o projeto existe lá.
import { readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { runProcess } from '@orca/process-host'
import { findHeavyQueueScript } from '../memory/host-heavy-command-queue'
import { vpsHeavyConfigDir } from './vps-heavy-config'

const DEFAULT_CHECK_S = 20
/** Mesmo padrão do script (`macExistsTtlS`, chave de topo do native.json). */
const DEFAULT_TTL_S = 600

export type ProbeRun = (cwd: string) => Promise<{ code: number | null; stdout: string }>
/** true = o cwd existe no Mac (e é o mesmo caminho); false = fica na VPS. */
export type MacProbe = (cwd: string, alias: string) => Promise<boolean>

/** true/false quando o script respondeu com certeza; null em erro ou script antigo (sai 2). */
export function parseMacProbe(
  code: number | null,
  stdout: string,
  cwd: string,
  alias: string
): boolean | null {
  if (code === 3) {
    return false
  }
  if (code !== 0) {
    return null
  }
  try {
    const parsed: unknown = JSON.parse(stdout)
    // O executor faz `cd` neste caminho: só vale se for o do job.
    if (
      typeof parsed !== 'object' ||
      !parsed ||
      !('cwd' in parsed) ||
      typeof parsed.cwd !== 'string' ||
      !('clone' in parsed) ||
      typeof parsed.clone !== 'string' ||
      !path.posix.isAbsolute(parsed.clone) ||
      !('peer' in parsed) ||
      typeof parsed.peer !== 'string'
    ) {
      return null
    }
    return (
      parsed.peer === alias &&
      parsed.cwd === cwd &&
      path.posix.isAbsolute(cwd) &&
      (cwd === parsed.clone || cwd.startsWith(`${parsed.clone}/`)) &&
      path.posix.normalize(cwd) === cwd
    )
  } catch {
    return null
  }
}

const defaultRun: ProbeRun = async (cwd) => {
  const script = await findHeavyQueueScript(os.homedir(), process.env.PATH)
  // Versões antigas tratam subcomandos desconhecidos como jobs.
  if (!script || !(await readFile(script, 'utf8').catch(() => '')).includes('mac-probe')) {
    return { code: null, stdout: '' }
  }
  try {
    const r = await runProcess({
      program: script,
      args: ['mac-probe', cwd],
      timeoutMs: (await readSeconds('macCheckTimeoutS', DEFAULT_CHECK_S)) * 1000 + 10000,
      maxOutputBytes: 64 * 1024
    })
    return { code: r.timedOut ? null : r.code, stdout: r.stdout }
  } catch {
    return { code: null, stdout: '' }
  }
}

async function readSeconds(key: string, fallback: number): Promise<number> {
  try {
    const raw: unknown = JSON.parse(
      await readFile(path.join(vpsHeavyConfigDir(), 'native.json'), 'utf8')
    )
    const value: unknown = typeof raw === 'object' && raw !== null ? Reflect.get(raw, key) : null
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback
  } catch {
    return fallback
  }
}

/** Cache por cwd pelo TTL do native.json. Só resposta certa entra; erro não é guardado. */
export function createMacProbe(
  run: ProbeRun = defaultRun,
  ttlMs: () => Promise<number> = async () =>
    (await readSeconds('macExistsTtlS', DEFAULT_TTL_S)) * 1000,
  now: () => number = Date.now
): MacProbe {
  const cache = new Map<string, { at: number; exists: boolean }>()
  return async (cwd, alias) => {
    const key = JSON.stringify([alias, cwd])
    const hit = cache.get(key)
    if (hit && now() - hit.at < (await ttlMs())) {
      return hit.exists
    }
    const { code, stdout } = await run(cwd)
    const exists = parseMacProbe(code, stdout, cwd, alias)
    if (exists === null) {
      return false
    }
    cache.set(key, { at: now(), exists })
    return exists
  }
}
