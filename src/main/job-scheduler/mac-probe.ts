// Sonda do clone no Mac: `vps-heavy mac-probe <cwd>`. O job nativo só vai ao Mac se o projeto existe lá,
// e roda na pasta que o script achou lá (o caminho no Mac costuma ser outro).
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
/** Pasta do job no Mac (o caminho lá pode ser outro); null = fica na VPS. */
export type MacProbe = (cwd: string, alias: string) => Promise<string | null>

const isCleanAbsolute = (p: string): boolean =>
  path.posix.isAbsolute(p) && path.posix.normalize(p) === p && !p.endsWith('/')

/**
 * Pasta no Mac quando o script respondeu que o clone existe; false = não existe (sai 3) ou está em
 * outro commit/com alterações (sai 4: o comando nunca roda no clone de trabalho);
 * null em erro, resposta fora do clone ou script antigo (sai 2).
 */
export function parseMacProbe(
  code: number | null,
  stdout: string,
  alias: string
): string | false | null {
  if (code === 3 || code === 4) {
    return false
  }
  if (code !== 0) {
    return null
  }
  try {
    const parsed: unknown = JSON.parse(stdout)
    if (
      typeof parsed !== 'object' ||
      !parsed ||
      !('cwd' in parsed) ||
      typeof parsed.cwd !== 'string' ||
      !('clone' in parsed) ||
      typeof parsed.clone !== 'string' ||
      !('peer' in parsed) ||
      typeof parsed.peer !== 'string'
    ) {
      return null
    }
    const { cwd, clone, peer } = parsed
    // O executor faz `cd` neste caminho: absoluto, normalizado e dentro do clone.
    if (peer !== alias) {
      return false
    }
    return isCleanAbsolute(clone) &&
      isCleanAbsolute(cwd) &&
      (cwd === clone || cwd.startsWith(`${clone}/`))
      ? cwd
      : null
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
  const cache = new Map<string, { at: number; macCwd: string | false }>()
  return async (cwd, alias) => {
    const key = JSON.stringify([alias, cwd])
    const hit = cache.get(key)
    if (hit && now() - hit.at < (await ttlMs())) {
      return hit.macCwd || null
    }
    const { code, stdout } = await run(cwd)
    const macCwd = parseMacProbe(code, stdout, alias)
    if (macCwd === null) {
      return null
    }
    cache.set(key, { at: now(), macCwd })
    return macCwd || null
  }
}
