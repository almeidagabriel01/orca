import { runProcess } from '@orca/process-host'
import { createMacProbe, type MacProbe } from './mac-probe'
import type { Executor } from './executor-types'
import type { ExecutionSettings } from './execution-settings'
import { parseTopFootprints } from '../memory/darwin-process-footprint'
import { PS_ARGS, parsePs, treeUsage, withFootprints } from './process-metrics'
import { runSpawned, type Usage } from './spawn-job'

const PID_MARK = '__ORCA_PID__'
/** Amostra do Mac: ps (árvore) e top (phys_footprint); sem o top vale o RSS. */
export const MAC_SAMPLE_COMMAND = `ps ${PS_ARGS.join(' ')} && { /usr/bin/top -l 1 -stats pid,mem 2>/dev/null || true; }`
const EXIT_MARK = '__ORCA_EXIT__'

export const shQuote = (value: string): string => `'${value.replaceAll("'", `'\\''`)}'`

export type SshRun = (
  args: string[],
  timeoutMs: number
) => Promise<{ code: number; stdout: string }>

const defaultSsh: SshRun = async (args, timeoutMs) => {
  try {
    const result = await runProcess({
      program: 'ssh',
      args,
      timeoutMs,
      maxOutputBytes: 16 * 1024 * 1024
    })
    return { code: result.timedOut ? 255 : (result.code ?? 255), stdout: result.stdout }
  } catch {
    return { code: 255, stdout: '' }
  }
}

/** Comando remoto: entra na pasta, anuncia o pid e fecha com uma marca de código; sem a marca, o host caiu. */
export function buildRemoteCommand(cwd: string, command: string, shell: string): string {
  return `cd ${shQuote(cwd)} && echo ${PID_MARK}$$ && ${shell} -lc ${shQuote(command)}; echo ${EXIT_MARK}$?`
}

/** Tira as marcas da saída; devolve o código remoto ou null quando a marca não chegou. */
export function parseRemoteOutput(raw: string): { exitCode: number | null; output: string } {
  const text = raw.replaceAll('\r', '')
  const match = new RegExp(`${EXIT_MARK}(\\d+)`).exec(text)
  const output = text
    .split('\n')
    .filter((line) => !line.includes(PID_MARK) && !line.includes(EXIT_MARK))
    .join('\n')
  return { exitCode: match ? Number(match[1]) : null, output }
}

/** Executor do Mac por ssh (alias do peer). `ssh` é injetável para teste. */
export function createRemoteExecutor(
  getSettings: () => ExecutionSettings,
  ssh: SshRun = defaultSsh,
  probe: MacProbe = createMacProbe()
): Executor {
  const sshBase = (s: ExecutionSettings): string[] => {
    const connectSecs = Math.max(1, Math.ceil(s.macReachTimeoutMs / 1000))
    // LogLevel=ERROR: sem o "Connection to <ip> closed" do -tt na saída do job.
    return [
      '-o',
      'BatchMode=yes',
      '-o',
      'LogLevel=ERROR',
      '-o',
      `ConnectTimeout=${connectSecs}`,
      s.macAlias
    ]
  }
  let probed: { at: number; ok: boolean; alias: string } | null = null

  const isReachable = async (): Promise<boolean> => {
    const settings = getSettings()
    if (!settings.macAlias) {
      return false
    }
    if (probed?.alias === settings.macAlias && Date.now() - probed.at < settings.macProbeCacheMs) {
      return probed.ok
    }
    const result = await ssh([...sshBase(settings), 'true'], settings.macReachTimeoutMs)
    probed = { at: Date.now(), ok: result.code === 0, alias: settings.macAlias }
    return probed.ok
  }

  return {
    host: 'mac',
    isReachable,
    run: async (request, signal) => {
      const settings = getSettings()
      const macCwd =
        settings.macAlias && !signal.aborted
          ? await probe(request.cwd, settings.macAlias).catch(() => null)
          : null
      if (!macCwd || signal.aborted) {
        return {
          ...(signal.aborted
            ? { kind: 'cancelled' as const }
            : { kind: 'host-lost' as const, reason: 'Projeto não confirmado no Mac' }),
          durationMs: 0,
          outputTail: '',
          peakMemoryBytes: 0,
          peakCpu: 0,
          meanCpu: 0
        }
      }
      let remotePid: number | null = null
      let pidBuf = ''
      const sample = async (): Promise<Usage | null> => {
        if (remotePid === null) {
          return null
        }
        // ps aqui é o do macOS: aceita -A -o, como o procps. O top dá o phys_footprint (RSS não conta comprimida nem swap).
        const result = await ssh(
          [...sshBase(settings), MAC_SAMPLE_COMMAND],
          settings.macReachTimeoutMs
        )
        const rows = withFootprints(parsePs(result.stdout), parseTopFootprints(result.stdout))
        return result.code === 0 ? treeUsage(rows, remotePid) : null
      }
      return runSpawned(
        {
          file: 'ssh',
          // -tt: se o ssh morre, o shell remoto recebe SIGHUP e leva o job junto.
          args: [
            '-tt',
            ...sshBase(settings),
            buildRemoteCommand(macCwd, request.command, settings.shell)
          ],
          detached: false
        },
        {
          signal,
          settings,
          sample,
          onData: (chunk) => {
            if (remotePid !== null) {
              return
            }
            pidBuf = (pidBuf + chunk).slice(-256)
            const found = new RegExp(`${PID_MARK}(\\d+)`).exec(pidBuf)
            if (found) {
              remotePid = Number(found[1])
            }
          },
          classify: ({ output }) => {
            const parsed = parseRemoteOutput(output)
            if (parsed.exitCode === null) {
              probed = { at: Date.now(), ok: false, alias: settings.macAlias }
              return {
                outcome: { kind: 'host-lost', reason: 'ssh caiu antes do fim do comando' },
                output: parsed.output
              }
            }
            return {
              outcome: { kind: 'exited', exitCode: parsed.exitCode, signal: null },
              output: parsed.output
            }
          }
        }
      )
    }
  }
}
