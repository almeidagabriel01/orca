import { execFile } from 'node:child_process'
import { runProcess } from '@orca/process-host'

const KEYCHAIN_COMMAND_TIMEOUT_MS = 3_000
const MAX_SECURITY_INTERACTIVE_BYTES = 4096

type SecurityCommandResult = {
  stdout: string
  stderr: string
}

export function isKeychainNotFoundError(error: unknown): boolean {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? (error as { code?: unknown }).code
      : undefined
  const message =
    error && typeof error === 'object'
      ? `${String((error as { stderr?: unknown }).stderr ?? '')} ${String(
          (error as { message?: unknown }).message ?? ''
        )}`.toLowerCase()
      : String(error).toLowerCase()
  return code === 44 || message.includes('could not be found') || message.includes('not be found')
}

export function execSecurityCommand(
  args: string[],
  connect?: (child: ReturnType<typeof execFile>) => void,
  keychainCommandTimeoutMs = KEYCHAIN_COMMAND_TIMEOUT_MS
): Promise<SecurityCommandResult> {
  return new Promise((resolve, reject) => {
    let settled = false
    let child: ReturnType<typeof execFile> | undefined
    const timer = setTimeout(() => {
      if (settled) {
        return
      }
      settled = true
      child?.kill()
      reject(
        Object.assign(new Error(`security timed out after ${keychainCommandTimeoutMs}ms`), {
          code: 'ETIMEDOUT',
          stderr: ''
        })
      )
    }, keychainCommandTimeoutMs)

    const settle = (callback: () => void): void => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      callback()
    }

    // execFile timeout signals the child; the outer timer also settles a callback that never returns.
    try {
      child = execFile(
        'security',
        args,
        { timeout: keychainCommandTimeoutMs },
        (error, stdout, stderr) => {
          if (error) {
            settle(() =>
              reject(
                Object.assign(error, {
                  stdout: String(stdout),
                  stderr: String(stderr)
                })
              )
            )
            return
          }
          settle(() => resolve({ stdout: String(stdout), stderr: String(stderr) }))
        }
      )
      connect?.(child)
    } catch (error) {
      child?.kill()
      settle(() => reject(error))
    }
  })
}

export async function readKeychainPassword(
  service: string,
  account: string
): Promise<string | null> {
  if (process.platform !== 'darwin') {
    return null
  }
  try {
    const { stdout } = await execSecurityCommand([
      'find-generic-password',
      '-s',
      service,
      '-a',
      account,
      '-w'
    ])
    if (stdout.trim()) {
      return stdout.trim()
    }
    throw new Error(`Could not read macOS Keychain item ${service}/${account}.`)
  } catch (error) {
    if (isKeychainNotFoundError(error)) {
      return null
    }
    throw error
  }
}

/** Updates a macOS Keychain item via `security -i` stdin so the secret never appears in argv. */
export async function writeKeychainPassword(
  service: string,
  account: string,
  password: string
): Promise<void> {
  if (process.platform !== 'darwin') {
    throw new Error('macOS Keychain is unavailable on this host.')
  }
  if (/[\r\n"\\]/.test(service) || /[\r\n"\\]/.test(account)) {
    throw new Error('Invalid macOS Keychain item target.')
  }
  const hex = Buffer.from(password, 'utf8').toString('hex')
  const input = `add-generic-password -U -s "${service}" -a "${account}" -X ${hex}\n`
  if (Buffer.byteLength(input) > MAX_SECURITY_INTERACTIVE_BYTES) {
    throw new Error('Credential exceeds macOS Keychain interactive command limit.')
  }
  const result = await runProcess({
    program: '/usr/bin/security',
    args: ['-i'],
    input,
    timeoutMs: KEYCHAIN_COMMAND_TIMEOUT_MS,
    maxOutputBytes: 16 * 1024
  })
  if (result.code !== 0 || result.timedOut || result.signal || result.outputTruncated) {
    throw new Error(`Could not write macOS Keychain item ${service}.`)
  }
}
