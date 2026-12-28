import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CloudCopyConsent } from '#shared/agent-launch/cloud/cloud-run-contract'
import { cloudCopyNeededPath, noteCopyNeeded } from '../bridge/cloud-chat-start-source'
import { cloudChatThreadsDirectory } from '../bridge/cloud-chat-thread'
import { cloudStartSource } from './cloud-start-source'

vi.mock('../../native-chat/agent-session-wire/host/structured-agent-session-registry', () => ({
  getStructuredAgentSessionHost: () => ({ deps: { journalDatabase: { stateDirectory: root } } })
}))

let root: string
let repoPath: string
let accountHome: string
let consent: CloudCopyConsent | undefined

const git = (cwd: string, ...args: string[]): string =>
  execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args],
    { cwd, encoding: 'utf8' }
  ).trim()

function commit(cwd: string, name: string): string {
  writeFileSync(join(cwd, name), name)
  git(cwd, 'add', name)
  git(cwd, 'commit', '-qm', name)
  return git(cwd, 'rev-parse', 'HEAD')
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'cloud-source-'))
  repoPath = join(root, 'clone')
  accountHome = join(root, 'account')
  consent = undefined
  mkdirSync(accountHome)
  const bare = join(root, 'origin.git')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare])
  execFileSync('git', ['init', '-q', '-b', 'main', repoPath])
  commit(repoPath, 'first')
  git(repoPath, 'push', '-q', bare, 'main')
  git(repoPath, 'remote', 'add', 'origin', 'git@github.com:acme/app.git')
  // Stands in for GitHub: whatever git asks over SSH is answered by the bare repository.
  const ssh = join(root, 'ssh.sh')
  writeFileSync(ssh, `#!/bin/sh\nexec git-upload-pack '${bare}'\n`, { mode: 0o755 })
  vi.stubEnv('GIT_SSH_COMMAND', ssh)
  vi.stubEnv('GIT_SSH_VARIANT', 'simple')
  git(repoPath, 'fetch', '-q', 'origin')
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

function check(
  request: { worktree?: string; baseBranch?: string; acceptUnpushed?: true },
  options: { worktreePath?: string; baseRef?: string; repoId?: string; accountKey?: string } = {}
) {
  const repo = { id: 'repo', path: repoPath, kind: 'git', cloudCopyConsent: consent }
  const runtime = {
    showRepo: async () => repo,
    parts: {
      catalog: {
        showManagedWorktree: async () => ({
          id: 'workspace',
          repoId: options.repoId ?? 'repo',
          path: options.worktreePath ?? repoPath,
          baseRef: options.baseRef
        })
      }
    }
  }
  return cloudStartSource(
    runtime as unknown as Parameters<typeof cloudStartSource>[0],
    { repo: 'id:repo', ...request },
    {
      accountChoice: 'system',
      account: { label: 'me', source: 'active' },
      accountKey: options.accountKey ?? 'key',
      accountHome
    }
  )
}

const needsOwner = { ok: false, problem: { code: 'cloud_copy_needs_owner', accountKey: 'key' } }
const state = (projects: object) =>
  writeFileSync(join(accountHome, '.claude.json'), JSON.stringify({ projects }))

describe.skipIf(process.platform === 'win32')('cloudStartSource', () => {
  it('starts from GitHub when everything is there', async () => {
    const head = git(repoPath, 'rev-parse', 'HEAD')
    await expect(check({ baseBranch: 'origin/main' })).resolves.toEqual({
      ok: true,
      source: { source: 'github', commit: head }
    })
  })

  it('says what stays behind, and never pushes it', async () => {
    const pushed = git(repoPath, 'rev-parse', 'HEAD')
    const local = commit(repoPath, 'local')
    writeFileSync(join(repoPath, 'first'), 'changed')

    await expect(check({ worktree: 'id:workspace' }, { baseRef: 'origin/main' })).resolves.toEqual({
      ok: false,
      problem: {
        code: 'cloud_commits_not_pushed',
        commits: 1,
        uncommittedChanges: true,
        startCommit: pushed
      }
    })
    await expect(check({ worktree: 'id:workspace', acceptUnpushed: true })).resolves.toEqual({
      ok: true,
      source: { source: 'github', commit: pushed }
    })
    expect(git(join(root, 'origin.git'), 'rev-parse', 'main')).not.toBe(local)
  })

  // Starting from the merged side would drop the branch's own pushed work.
  it('starts from the branch’s own pushed commit past a merge nobody pushed', async () => {
    const bare = join(root, 'origin.git')
    git(repoPath, 'checkout', '-qb', 'side')
    commit(repoPath, 'side')
    git(repoPath, 'push', '-q', bare, 'side')
    git(repoPath, 'checkout', '-q', 'main')
    const pushed = commit(repoPath, 'own')
    git(repoPath, 'push', '-q', bare, 'main')
    git(repoPath, 'merge', '-q', '--no-ff', '-m', 'merge', 'side')

    await expect(check({ worktree: 'id:workspace', acceptUnpushed: true })).resolves.toEqual({
      ok: true,
      source: { source: 'github', commit: pushed }
    })
  })

  it('refuses a base branch from another repository than `origin`', async () => {
    git(repoPath, 'remote', 'add', 'fork', 'git@github.com:someone/app.git')
    git(repoPath, 'update-ref', 'refs/remotes/fork/main', commit(repoPath, 'ours'))
    git(repoPath, 'branch', '-q', '--set-upstream-to=fork/main')
    const mismatch = { ok: false, problem: { code: 'cloud_origin_mismatch', remote: 'fork' } }

    await expect(check({ baseBranch: 'fork/main' })).resolves.toEqual(mismatch)
    await expect(check({ baseBranch: 'main' })).resolves.toEqual(mismatch)
    await expect(check({ worktree: 'id:workspace' })).resolves.toEqual(mismatch)
  })

  it('refuses a commit that only another repository holds, and an empty `origin`', async () => {
    git(repoPath, 'remote', 'add', 'fork', 'git@github.com:someone/app.git')
    const theirs = commit(repoPath, 'theirs')
    git(repoPath, 'update-ref', 'refs/remotes/fork/pr', theirs)
    await expect(check({ baseBranch: theirs })).resolves.toEqual({
      ok: false,
      problem: { code: 'cloud_origin_mismatch', remote: 'fork' }
    })

    git(repoPath, 'remote', 'remove', 'fork')
    rmSync(join(root, 'origin.git'), { recursive: true, force: true })
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', join(root, 'origin.git')])
    await expect(check({ baseBranch: 'main' })).rejects.toThrow('Push it first')
  })

  it('sends a copy only after the owner allowed it', async () => {
    git(repoPath, 'remote', 'remove', 'origin')
    await expect(check({ baseBranch: 'main' })).resolves.toMatchObject(needsOwner)
    consent = { key: 'denied' }
    await expect(check({ baseBranch: 'main' })).resolves.toMatchObject(needsOwner)
    consent = { other: 'allowed' }
    await expect(check({ baseBranch: 'main' })).resolves.toMatchObject(needsOwner)
    consent = { key: 'allowed' }
    await expect(check({ baseBranch: 'main' })).resolves.toMatchObject({
      ok: true,
      source: { source: 'copy' }
    })
  })

  it('goes to GitHub without an answer while the CLI may not upload', async () => {
    consent = { key: 'denied' }
    state({ [repoPath]: { hasTrustDialogAccepted: true } })
    await expect(check({ baseBranch: 'origin/main' })).resolves.toMatchObject({ ok: true })
  })

  it('remembers a refused account for the project, and lets another account start at once', async () => {
    noteCopyNeeded(cloudCopyNeededPath(cloudChatThreadsDirectory(root), 'key', repoPath))
    const worktreePath = join(root, 'worktree')
    git(repoPath, 'worktree', 'add', '-q', '-b', 'side', worktreePath)
    const started = { worktree: 'id:workspace' }
    await expect(check(started, { worktreePath })).resolves.toMatchObject(needsOwner)
    await expect(check({})).resolves.toMatchObject(needsOwner)
    await expect(check({}, { accountKey: 'other' })).resolves.toMatchObject({
      source: { source: 'github' }
    })
    noteCopyNeeded(cloudCopyNeededPath(cloudChatThreadsDirectory(root), 'third', root))
    await expect(check({}, { accountKey: 'third' })).resolves.toMatchObject({ ok: true })
  })

  it('asks when an old "yes" would let the CLI upload this clone unasked', async () => {
    const worktreePath = join(root, 'worktree')
    git(repoPath, 'worktree', 'add', '-q', '-b', 'side', worktreePath)
    for (const folder of [repoPath, worktreePath]) {
      state({ [folder]: { hasAgreedToCloudUpload: true } })
      consent = undefined
      await expect(check({ baseBranch: 'origin/main' })).resolves.toMatchObject(needsOwner)
      // Which way the CLI goes can't be told then, so the result comes back as a patch.
      consent = { key: 'allowed' }
      await expect(check({ baseBranch: 'origin/main' })).resolves.toEqual({
        ok: true,
        source: { source: 'copy', commit: git(repoPath, 'rev-parse', 'HEAD') }
      })
    }
  })

  it('names the commit of a copy only when the owner allowed one', async () => {
    const head = git(repoPath, 'rev-parse', 'HEAD')
    const github = { ok: true, source: { source: 'github', commit: head } }
    consent = { key: 'denied' }
    await expect(check({ baseBranch: 'origin/main' })).resolves.toEqual(github)
    consent = { key: 'allowed' }
    await expect(check({ baseBranch: 'origin/main' })).resolves.toEqual({ ...github, copy: head })
  })

  it('counts a state file it cannot read as a "yes"', async () => {
    for (const content of ['not json', '[]', '{"projects":3}']) {
      writeFileSync(join(accountHome, '.claude.json'), content)
      await expect(check({ baseBranch: 'origin/main' })).resolves.toMatchObject(needsOwner)
    }
  })

  it("never takes another project's workspace", async () => {
    consent = { key: 'allowed' }
    await expect(check({ worktree: 'id:workspace' }, { repoId: 'other' })).rejects.toThrow(
      'another project'
    )
  })
})
