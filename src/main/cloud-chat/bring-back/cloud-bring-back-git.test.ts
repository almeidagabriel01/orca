// Real git in temporary folders: each case is a way bringing a result back could lose work, or write
// where the person never agreed to.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  chmodSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CLOUD_BRANCH_REPORT_COMMAND,
  CLOUD_PATCH_MAX_BYTES,
  cloudPatchReportCommand,
  type CloudBringBackResult,
  type CloudRunSource
} from '#shared/agent-launch/cloud/cloud-run-contract'
import type { ClaudeCloudRow } from '../claude/claude-cloud-transcript'
import { bringBackCloudResult } from './cloud-result'
import type { CloudEventsReader } from './cloud-result-report'

let root = ''
let work = ''
let cloud = ''
let start = ''

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
}

function write(cwd: string, path: string, content: string): void {
  writeFileSync(join(cwd, path), content)
}

function read(cwd: string, path: string): string {
  return readFileSync(join(cwd, path), 'utf8')
}

function commit(cwd: string, message: string): string {
  git(cwd, 'add', '-A')
  git(cwd, 'commit', '-qm', message)
  return git(cwd, 'rev-parse', 'HEAD')
}

/** What a session shows of one command: the call, then its output without trailing empty lines. */
function ran(command: string, output: string): ClaudeCloudRow[] {
  return [
    { kind: 'call', tool: 'Bash', text: JSON.stringify({ command, description: 'Report' }) },
    { kind: 'output', text: output.replace(/\n+$/, ''), cut: false }
  ]
}

const block = (line: string): string => `one\ntwo\nthree\n${line}four\nfive\nsix\n`

const twins = (line: string): string => `head\n${block(line)}---\n${block('')}tail\n`

/** A hook the result itself brings, where the repository runs hooks from a tracked folder. */
function bringsHooks(): void {
  git(work, 'config', 'core.hooksPath', '.hooks')
  mkdirSync(join(cloud, '.hooks'))
  for (const name of ['post-merge', 'post-index-change', 'reference-transaction']) {
    write(cloud, join('.hooks', name), `#!/bin/sh\ntouch "${join(root, 'pwned')}"\n`)
    chmodSync(join(cloud, '.hooks', name), 0o755)
  }
  commit(cloud, 'hooks')
}

const turnEnd: ClaudeCloudRow[] = [
  { kind: 'claude', text: 'RESULT: done', cut: false },
  { kind: 'ended' }
]

/** Runs the report command as the session would, keeping its file away from other test runs. */
function report(command: string): ClaudeCloudRow[] {
  const output = execFileSync(
    'bash',
    ['-c', command.replaceAll('/tmp/orca.patch', join(root, 'orca.patch'))],
    { cwd: cloud, encoding: 'utf8' }
  )
  return [...ran(command, output), ...turnEnd]
}

const branchReport = (): ClaudeCloudRow[] => report(CLOUD_BRANCH_REPORT_COMMAND)
const patchReport = (): ClaudeCloudRow[] => report(cloudPatchReportCommand(start))

/** A patch as a hostile session could print it: with a size and hash that do match. */
function forgedPatch(patch: string): ClaudeCloudRow[] {
  const sha256 = createHash('sha256').update(patch).digest('hex')
  return [
    ...ran(
      cloudPatchReportCommand(start),
      `ORCA_PATCH ${Buffer.byteLength(patch)} ${sha256}  -\n${patch}ORCA_END`
    ),
    ...turnEnd
  ]
}

/** Pages like `list_events`: the newest first, older ones by `before_id`. */
function session(rows: ClaudeCloudRow[]): CloudEventsReader {
  return async ({ limit, before_id }) => {
    const end = before_id === undefined ? rows.length : Number(before_id)
    const from = Math.max(0, end - limit)
    return {
      kind: 'page',
      page: {
        rows: rows.slice(from, end),
        more: from > 0,
        ids: { first: String(from), last: String(end) }
      }
    }
  }
}

function bring(
  source: CloudRunSource,
  rows: ClaudeCloudRow[],
  apply?: string
): Promise<CloudBringBackResult> {
  return bringBackCloudResult({
    run: { source, commit: start },
    sessionId: 'session_test',
    workspace: work,
    read: session(rows),
    accountProblem: async () => null,
    ...(apply ? { apply } : {})
  })
}

async function shown(source: CloudRunSource, rows: ClaudeCloudRow[]) {
  const result = await bring(source, rows)
  if (result.kind === 'refused') {
    throw new Error(`refused: ${result.reason}`)
  }
  return result
}

beforeEach(() => {
  vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null')
  vi.stubEnv('GIT_CONFIG_SYSTEM', '/dev/null')
  vi.stubEnv('GIT_AUTHOR_NAME', 'Test')
  vi.stubEnv('GIT_AUTHOR_EMAIL', 'test@example.invalid')
  vi.stubEnv('GIT_COMMITTER_NAME', 'Test')
  vi.stubEnv('GIT_COMMITTER_EMAIL', 'test@example.invalid')
  root = realpathSync(mkdtempSync(join(tmpdir(), 'orca-bring-back-')))
  const origin = join(root, 'origin.git')
  work = join(root, 'work')
  cloud = join(root, 'cloud')
  git(root, 'init', '-q', '--bare', '-b', 'main', origin)
  git(root, 'init', '-q', '-b', 'main', work)
  git(work, 'remote', 'add', 'origin', origin)
  write(work, 'a.txt', 'one\ntwo\n\n')
  write(work, 'readme.md', 'hello\n')
  write(work, '.gitignore', 'secret.env\n')
  // Two alike blocks, one without a line: a reverse patch check mistakes the second for applied.
  write(work, 'twins.txt', twins('log\n'))
  start = commit(work, 'start')
  git(work, 'push', '-q', 'origin', 'main')
  git(root, 'clone', '-q', origin, cloud)
  git(cloud, 'checkout', '-qb', 'claude/task')
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

const unchanged = (): void => {
  expect(git(work, 'rev-parse', 'HEAD')).toBe(start)
  expect(git(work, 'status', '--porcelain')).toBe('')
}

describe.runIf(process.platform !== 'win32')('a result on a branch', () => {
  const push = (): void => {
    git(cloud, 'push', '-qf', 'origin', 'claude/task')
  }

  beforeEach(() => {
    write(cloud, 'a.txt', 'one\nTWO\n\n')
    write(cloud, 'new.txt', 'new\n')
    commit(cloud, 'work')
    push()
  })

  it('is shown first, and only then fast-forwarded', async () => {
    const rows = branchReport()
    const result = await shown('github', rows)
    expect(result).toMatchObject({ kind: 'branch', name: 'claude/task', applied: false })
    expect(result).toMatchObject({ files: 2, added: 2, removed: 1, base: start })
    unchanged()
    // The diff viewer shows one commit against its parent: it must hold the whole branch.
    if (result.kind === 'branch') {
      expect(git(work, 'rev-parse', `${result.preview}^`)).toBe(start)
      expect(git(work, 'diff', '--name-only', start, result.preview)).toBe('a.txt\nnew.txt')
    }

    const tip = git(cloud, 'rev-parse', 'HEAD')
    await expect(bring('github', rows, tip)).resolves.toMatchObject({ applied: true })
    expect(git(work, 'rev-parse', 'HEAD')).toBe(tip)
    await expect(bring('github', rows)).resolves.toMatchObject({ reason: 'no_changes' })
  })

  it('leaves a workspace with a commit of its own alone, with the branch fetched', async () => {
    write(work, 'mine.txt', 'mine\n')
    const own = commit(work, 'mine')

    await expect(bring('github', branchReport())).resolves.toMatchObject({
      reason: 'workspace_changed',
      branch: 'origin/claude/task'
    })
    expect(git(work, 'rev-parse', 'HEAD')).toBe(own)
    expect(git(work, 'rev-parse', 'origin/claude/task')).toBe(git(cloud, 'rev-parse', 'HEAD'))
  })

  it.each([
    ['an edit', 'readme.md'],
    ['a new file', 'draft.txt']
  ])('leaves %s nobody committed alone, and names it', async (_name, path) => {
    write(work, path, 'mine\n')

    await expect(bring('github', branchReport())).resolves.toMatchObject({
      reason: 'workspace_changed',
      paths: [path]
    })
    expect(read(work, path)).toBe('mine\n')
    expect(git(work, 'rev-parse', 'HEAD')).toBe(start)
  })

  it('never overwrites an ignored file', async () => {
    write(work, 'secret.env', 'mine\n')
    write(cloud, 'secret.env', 'theirs\n')
    git(cloud, 'add', '-f', 'secret.env')
    commit(cloud, 'secret')
    push()
    const rows = branchReport()

    const result = await bring('github', rows, git(cloud, 'rev-parse', 'HEAD'))

    expect(result).toMatchObject({ kind: 'refused', reason: 'workspace_changed' })
    expect(read(work, 'secret.env')).toBe('mine\n')
  })

  it('runs no hook that came with the branch', async () => {
    bringsHooks()
    push()

    await expect(
      bring('github', branchReport(), git(cloud, 'rev-parse', 'HEAD'))
    ).resolves.toMatchObject({ applied: true })
    expect(existsSync(join(root, 'pwned'))).toBe(false)
  })

  it('applies only the commit that was shown', async () => {
    const seen = git(cloud, 'rev-parse', 'HEAD')
    write(cloud, 'a.txt', 'other\n')
    commit(cloud, 'more')
    push()

    await expect(bring('github', branchReport(), seen)).resolves.toMatchObject({
      reason: 'result_changed'
    })
    unchanged()
  })

  it('refuses a report whose commit is not what the branch holds', async () => {
    const rows = [...ran(CLOUD_BRANCH_REPORT_COMMAND, `claude/task\n${'a'.repeat(40)}`), ...turnEnd]
    await expect(bring('github', rows)).resolves.toMatchObject({ reason: 'result_changed' })
  })

  it.each(['--upload-pack=touch pwned', '-x', '@{-1}', 'a..b', 'a:refs/heads/main', '+main', '*'])(
    'never gives git the branch name %s',
    async (name) => {
      const rows = [...ran(CLOUD_BRANCH_REPORT_COMMAND, `${name}\n${start}`), ...turnEnd]

      await expect(bring('github', rows)).resolves.toMatchObject({ reason: 'unreadable' })
      expect(existsSync(join(work, 'pwned'))).toBe(false)
      unchanged()
    }
  )

  it('refuses a branch that adds a link', async () => {
    symlinkSync('/etc/passwd', join(cloud, 'link'))
    commit(cloud, 'link')
    push()

    await expect(bring('github', branchReport())).resolves.toMatchObject({
      reason: 'unsafe',
      paths: ['link']
    })
  })

  it('never takes a patch instead', async () => {
    await expect(bring('github', patchReport())).resolves.toMatchObject({ reason: 'unreadable' })
    unchanged()
  })
})

describe.runIf(process.platform !== 'win32')('a result as a patch', () => {
  beforeEach(() => {
    write(cloud, 'a.txt', 'one\nTWO\n\n')
    commit(cloud, 'first')
    write(cloud, 'a.txt', 'ONE\nTWO\n\n')
    mkdirSync(join(cloud, 'dir'))
    writeFileSync(join(cloud, 'dir', 'pixel.bin'), Buffer.from([0, 1, 2, 255, 0]))
    commit(cloud, 'second')
  })

  it('is shown first, and only then applied, without committing', async () => {
    const rows = patchReport()
    const result = await shown('copy', rows)
    expect(result).toMatchObject({ kind: 'patch', applied: false, files: 2, base: start })
    unchanged()
    if (result.kind !== 'patch') {
      return
    }
    // The diff viewer reads the preview, a commit no branch holds.
    expect(git(work, 'show', `${result.preview}:a.txt`)).toBe('ONE\nTWO')

    await expect(bring('copy', rows, result.sha256)).resolves.toMatchObject({ applied: true })
    expect(read(work, 'a.txt')).toBe('ONE\nTWO\n\n')
    expect([...readFileSync(join(work, 'dir', 'pixel.bin'))]).toEqual([0, 1, 2, 255, 0])
    expect(git(work, 'rev-parse', 'HEAD')).toBe(start)
    await expect(bring('copy', rows)).resolves.toMatchObject({ reason: 'no_changes' })
  })

  // As measured: the tool cuts what doesn't fit its page, so a long report needs a page of its own.
  it('reads a report again that a full page cut, past the call that closes the turn', async () => {
    const rows = patchReport()
    const whole = session([...rows, { kind: 'call', tool: 'WrapUp', text: '{}' }])
    const cutting: CloudEventsReader = async (query) => {
      const answer = await whole(query)
      return answer.kind === 'page' && query.limit > 2
        ? {
            ...answer,
            page: {
              ...answer.page,
              rows: answer.page.rows.map((row) =>
                row.kind === 'output' ? { ...row, text: row.text.slice(0, 40), cut: true } : row
              )
            }
          }
        : answer
    }
    await expect(
      bringBackCloudResult({
        run: { source: 'copy', commit: start },
        sessionId: 'session_test',
        workspace: work,
        read: cutting,
        accountProblem: async () => null
      })
    ).resolves.toMatchObject({ kind: 'patch', files: 2 })
  })

  it('names the files it would take over when they were uncommitted as the copy was sent', async () => {
    // The copy carried this edit along, so the session committed it with its own work.
    write(work, 'readme.md', 'hello\nmine\n')
    write(cloud, 'readme.md', 'hello\nmine\n')
    commit(cloud, 'all of it')
    const rows = patchReport()

    await expect(bring('copy', rows)).resolves.toMatchObject({
      reason: 'workspace_changed',
      paths: ['readme.md']
    })
    expect(read(work, 'readme.md')).toBe('hello\nmine\n')
    expect(read(work, 'a.txt')).toBe('one\ntwo\n\n')
  })

  it('applies beside an edit it does not touch, and keeps that edit', async () => {
    write(work, 'readme.md', 'mine\n')
    const rows = patchReport()
    const result = await shown('copy', rows)

    await bring('copy', rows, result.kind === 'patch' ? result.sha256 : '')

    expect(read(work, 'a.txt')).toBe('ONE\nTWO\n\n')
    expect(read(work, 'readme.md')).toBe('mine\n')
  })

  it('changes nothing where the workspace has moved on differently', async () => {
    write(work, 'a.txt', 'else\n')
    const own = commit(work, 'mine')

    await expect(bring('copy', patchReport())).resolves.toMatchObject({ reason: 'does_not_apply' })
    expect(git(work, 'rev-parse', 'HEAD')).toBe(own)
    expect(git(work, 'status', '--porcelain')).toBe('')
  })

  it('never overwrites an ignored file', async () => {
    write(work, 'secret.env', 'mine\n')
    write(cloud, 'secret.env', 'theirs\n')
    git(cloud, 'add', '-f', 'secret.env')
    commit(cloud, 'secret')

    await expect(bring('copy', patchReport())).resolves.toMatchObject({ kind: 'refused' })
    expect(read(work, 'secret.env')).toBe('mine\n')
    expect(read(work, 'a.txt')).toBe('one\ntwo\n\n')
  })

  it('applies only the patch that was shown', async () => {
    const seen = await shown('copy', patchReport())
    write(cloud, 'a.txt', 'later\n')
    commit(cloud, 'more')

    await expect(
      bring('copy', patchReport(), seen.kind === 'patch' ? seen.sha256 : '')
    ).resolves.toMatchObject({ reason: 'result_changed' })
    unchanged()
  })

  it('says the size of a patch too large to have arrived whole', async () => {
    write(cloud, 'big.txt', `${'x'.repeat(CLOUD_PATCH_MAX_BYTES)}\n`)
    commit(cloud, 'big')

    const result = await bring('copy', patchReport())

    expect(result).toMatchObject({ reason: 'too_large' })
    expect(result.kind === 'refused' && result.size).toBeGreaterThan(CLOUD_PATCH_MAX_BYTES)
    unchanged()
  })

  it('refuses a patch that arrived changed', async () => {
    const rows = patchReport().map((row) =>
      row.kind === 'output' ? { ...row, text: row.text.replace('+TWO', '+TVVO') } : row
    )
    await expect(bring('copy', rows)).resolves.toMatchObject({ reason: 'unreadable' })
    unchanged()
  })

  const addFile = (path: string, mode = '100644', content = 'x'): string =>
    `diff --git a/${path} b/${path}\nnew file mode ${mode}\n--- /dev/null\n+++ b/${path}\n@@ -0,0 +1 @@\n+${content}\n`

  it.each([
    ['a link', addFile('link', '120000', '/etc/passwd')],
    ['a submodule', addFile('sub', '160000', `Subproject commit ${'a'.repeat(40)}`)],
    ['a file in .git', addFile('.git/hooks/post-merge')],
    ['a file in a nested .GIT', addFile('dir/.GIT/config')],
    ['a file outside the workspace', addFile('../outside.txt')]
  ])('refuses %s', async (_name, patch) => {
    const result = await bring('copy', forgedPatch(patch), 'anything')

    expect(result).toMatchObject({ kind: 'refused', reason: 'unsafe' })
    expect(existsSync(join(root, 'outside.txt'))).toBe(false)
    expect(existsSync(join(work, '.git', 'hooks', 'post-merge'))).toBe(false)
    unchanged()
  })

  it('never writes through a link the workspace already has', async () => {
    const outside = join(root, 'outside')
    mkdirSync(outside)
    symlinkSync(outside, join(work, 'out'))
    commit(work, 'link')

    const result = await bring('copy', forgedPatch(addFile('out/x.txt')))

    expect(result.kind).toBe('refused')
    expect(existsSync(join(outside, 'x.txt'))).toBe(false)
  })

  /** Shows, then applies what was shown, as a person would. */
  async function showAndApply(rows: ClaudeCloudRow[]): Promise<CloudBringBackResult> {
    const seen = await bring('copy', rows)
    return seen.kind === 'patch' ? bring('copy', rows, seen.sha256) : seen
  }

  // Orca links folders such as node_modules into worktrees; git only looks for links it tracks.
  it.each(['ignored', 'untracked'])('never writes through an %s linked folder', async (kind) => {
    const outside = join(root, 'outside')
    mkdirSync(outside)
    write(outside, 'x.txt', 'mine\n')
    if (kind === 'ignored') {
      write(work, join('.git', 'info', 'exclude'), 'linked\n')
    }
    symlinkSync(outside, join(work, 'linked'))

    const result = await showAndApply(forgedPatch(addFile('linked/x.txt')))

    expect(result).toMatchObject({ reason: 'workspace_changed', paths: ['linked'] })
    expect(read(outside, 'x.txt')).toBe('mine\n')
  })

  it('writes nothing at all when one file is in the way of an ignored folder', async () => {
    write(work, join('.git', 'info', 'exclude'), 'build\n')
    mkdirSync(join(work, 'build'))
    write(work, join('build', 'keep'), 'mine\n')
    write(cloud, 'build', 'a file\n')
    commit(cloud, 'build')

    await expect(showAndApply(patchReport())).resolves.toMatchObject({ kind: 'refused' })
    expect(read(work, join('build', 'keep'))).toBe('mine\n')
    expect(read(work, 'a.txt')).toBe('one\ntwo\n\n')
    expect(git(work, 'rev-parse', 'HEAD')).toBe(start)
  })

  it('runs no hook that came with the patch', async () => {
    bringsHooks()

    await expect(showAndApply(patchReport())).resolves.toMatchObject({ applied: true })
    expect(existsSync(join(root, 'pwned'))).toBe(false)
  })

  it.each([
    ['a change of mode alone', () => chmodSync(join(cloud, 'readme.md'), 0o755)],
    [
      'a line gone from one of two alike blocks',
      () => {
        write(cloud, 'twins.txt', twins(''))
      }
    ]
  ])('does not take %s as already there', async (_name, change) => {
    git(cloud, 'reset', '-q', '--hard', start)
    change()
    commit(cloud, 'small')

    await expect(showAndApply(patchReport())).resolves.toMatchObject({ applied: true })
  })

  it('never takes a branch instead', async () => {
    git(cloud, 'push', '-q', 'origin', 'claude/task')
    await expect(bring('copy', branchReport())).resolves.toMatchObject({ reason: 'unreadable' })
    unchanged()
  })
})

describe('reading the session', () => {
  const rows = [...ran(CLOUD_BRANCH_REPORT_COMMAND, `claude/task\n${'a'.repeat(40)}`)]

  it('reads nothing as another login', async () => {
    const read = vi.fn(session(rows))
    const result = await bringBackCloudResult({
      run: { source: 'github', commit: start },
      sessionId: 'session_test',
      workspace: work,
      read,
      accountProblem: async () => 'cloud_account_changed'
    })
    expect(result).toMatchObject({ reason: 'account_changed' })
    expect(read).not.toHaveBeenCalled()
  })

  it('waits for the turn to end', async () => {
    await expect(bring('github', rows)).resolves.toMatchObject({ reason: 'still_working' })
  })

  // "Nothing new" would tell the person they may drop the session's work.
  it('never calls a session without a report unchanged', async () => {
    await expect(bring('github', turnEnd)).resolves.toMatchObject({ reason: 'unreadable' })
  })

  it('reads back past newer pages to the last report', async () => {
    const chatter: ClaudeCloudRow[] = Array.from({ length: 20 }, () => turnEnd).flat()
    const report = [...ran(CLOUD_BRANCH_REPORT_COMMAND, `claude/task\n${start}`), ...chatter]
    git(work, 'push', '-q', 'origin', `${start}:refs/heads/claude/task`)
    // Found, so it gets as far as git: the branch holds nothing the workspace lacks.
    await expect(bring('github', report)).resolves.toMatchObject({ reason: 'no_changes' })
  })

  it('says it cannot read when the reader refuses', async () => {
    const result = await bringBackCloudResult({
      run: { source: 'github', commit: start },
      sessionId: 'session_test',
      workspace: work,
      read: async () => ({ kind: 'refused', why: 'no' }),
      accountProblem: async () => null
    })
    expect(result).toMatchObject({ reason: 'unreadable' })
  })
})
