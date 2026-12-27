import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  CLOUD_PATCH_END_LINE,
  CLOUD_PATCH_MAX_BYTES,
  cloudPatchReportCommand
} from '#shared/agent-launch/cloud/cloud-run-contract'
import { moveHeadBack, type GitRun } from './cloud-result-git'

const posix = process.platform !== 'win32'

describe.runIf(posix)('the command a copied session runs last', () => {
  let dir = ''
  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim()

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'orca-cloud-report-'))
    git('init', '-q')
    git('config', 'user.email', 'test@example.invalid')
    git('config', 'user.name', 'Test')
    writeFileSync(join(dir, 'a.txt'), 'one\n\n')
    git('add', '-A')
    git('commit', '-qm', 'start')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('prints the size and hash of the whole diff, at most the limit of it, and an end line', () => {
    const start = git('rev-parse', 'HEAD')
    writeFileSync(join(dir, 'a.txt'), `${'x'.repeat(2 * CLOUD_PATCH_MAX_BYTES)}\n`)
    git('commit', '-qam', 'long')

    const output = execFileSync('bash', ['-c', cloudPatchReportCommand(start)], {
      cwd: dir,
      encoding: 'utf8'
    })

    const patch = execFileSync('git', ['diff', '--binary', '--full-index', start, 'HEAD'], {
      cwd: dir
    })
    const sha256 = createHash('sha256').update(patch).digest('hex')
    const [header, ...rest] = output.trimEnd().split('\n')
    // macOS `wc` pads its number with spaces; a real session is Linux, and the reader takes both.
    expect(header).toMatch(new RegExp(`^ORCA_PATCH +${patch.length} ${sha256}  -$`))
    expect(rest.at(-1)).toMatch(new RegExp(`${CLOUD_PATCH_END_LINE}$`))
    expect(Buffer.byteLength(output)).toBeGreaterThan(CLOUD_PATCH_MAX_BYTES)
    expect(Buffer.byteLength(output)).toBeLessThan(25_000)
  })

  it('never puts anything but a commit id into the command', () => {
    for (const commit of ['HEAD', '--output=/tmp/x', 'abc; rm -rf ~', `${'a'.repeat(40)}\nrm`]) {
      expect(() => cloudPatchReportCommand(commit)).toThrow('Not a commit id.')
    }
  })
})

describe('giving HEAD back after a patch is applied', () => {
  const refusing =
    (head: string): GitRun =>
    async (args) => {
      if (args.includes('update-ref')) {
        throw new Error('cannot lock ref')
      }
      return `${head}\n`
    }

  // Calling this applied would leave a commit on the person's branch that nobody was told about.
  it('says so when the result stayed committed', async () => {
    await expect(moveHeadBack(refusing('preview'), 'base', 'preview')).rejects.toThrow(
      'git reset --soft HEAD~1'
    )
  })

  it('leaves a commit made on top of it alone', async () => {
    await expect(moveHeadBack(refusing('theirs'), 'base', 'preview')).resolves.toBeUndefined()
  })
})
