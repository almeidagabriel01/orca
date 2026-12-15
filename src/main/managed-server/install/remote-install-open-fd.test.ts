// Run the generated fd-open in the host /bin/sh: dash on Linux, bash 3.2 on macOS.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { posixOpenFd } from './remote-install-open-fd'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

function run(script: string): { code: number | null; stdout: string } {
  // A shell that spins on exit is killed by the timeout and reports a null status.
  const result = spawnSync('/bin/sh', ['-c', script], { encoding: 'utf8', timeout: 5000 })
  return { code: result.status, stdout: result.stdout }
}

describe.skipIf(process.platform === 'win32')('posixOpenFd', () => {
  const file = (): string => {
    const root = mkdtempSync(join(tmpdir(), 'orca-open-fd-'))
    roots.push(root)
    const path = join(root, 'f')
    writeFileSync(path, 'x')
    return path
  }

  it.each(['<', '>>', '<>'] as const)('opens the fd and exits normally (%s)', (operator) => {
    const open = posixOpenFd(7, operator, `'${file()}'`)
    expect(run(`${open} || exit 9; echo OPEN; exit 3`)).toEqual({ code: 3, stdout: 'OPEN\n' })
  })

  it.each(['<', '>>', '<>'] as const)('falls through when the file is gone (%s)', (operator) => {
    const missing = `'${join(tmpdir(), 'orca-open-fd-missing', 'f')}'`
    expect(
      run(`${posixOpenFd(7, operator, missing)} || { echo FELL; exit 4; }; echo WRONG`)
    ).toEqual({ code: 4, stdout: 'FELL\n' })
    expect(
      run(`if ${posixOpenFd(7, operator, missing)}; then echo WRONG; else echo FELL; fi`)
    ).toEqual({ code: 0, stdout: 'FELL\n' })
  })
})
