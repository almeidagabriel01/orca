import type { CloudStartProblem } from '#shared/agent-launch/cloud/cloud-run-contract'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '#shared/execution-host/execution-host'
import { isFolderRepo } from '#shared/repository/repo-kind'
import { gitExecFileAsync } from '../../git/command-runner/git-exec-file'
import { getDefaultBaseRefAsync } from '../../git/refs/resolution/repo-default-base-ref'
import { parseGitHubRemoteIdentity } from '../../github/repositories/github-remote-identity-parsing'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { WorkspaceLookupsPart } from '../../runtime/workspaces/catalog/workspace-lookups-part'
import { copyWasNeeded, type CloudStartSource } from '../bridge/cloud-chat-start-source'
import { cloudChatThreadsDirectory } from '../bridge/cloud-chat-thread'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { claudeMayUploadUnasked } from './cloud-cli-upload-yes'
import type { CloudStartAccount } from './cloud-start-account'
import type { CloudStartRequest } from './cloud-start-check'

const FETCH_TIMEOUT_MS = 60_000

export type CloudStartRuntime = Pick<OrcaRuntimeService, 'showRepo'> & {
  parts: { catalog: Pick<WorkspaceLookupsPart, 'showManagedWorktree'> }
}

type Git = (...args: string[]) => Promise<string>

/** The remote a ref lives on, itself or through its upstream; null when git names none. */
async function remoteOf(git: Git, ref: string): Promise<string | null> {
  const name = await git(
    'rev-parse',
    '--verify',
    '--quiet',
    '--symbolic-full-name',
    '--end-of-options',
    ref
  ).catch(() => '')
  if (name.startsWith('refs/heads/')) {
    const upstream = await git('for-each-ref', '--format=%(upstream:remotename)', name)
    // `.` is an upstream in this repository.
    return upstream && upstream !== '.' ? upstream : null
  }
  if (!name.startsWith('refs/remotes/')) {
    return null
  }
  const tracked = name.slice('refs/remotes/'.length)
  // A remote's own name may hold slashes, so the longest match wins.
  const remotes = (await git('remote')).split('\n').filter((r) => tracked.startsWith(`${r}/`))
  return remotes.sort((a, b) => b.length - a.length)[0] ?? null
}

/** Whether `remote` is another repository than the one at `originUrl`. */
async function isOtherRepository(git: Git, remote: string, originUrl: string): Promise<boolean> {
  if (remote === 'origin') {
    return false
  }
  const name = (url: string): string => {
    const found = parseGitHubRemoteIdentity(url)
    return found ? `${found.host}/${found.owner}/${found.repo}`.toLowerCase() : url
  }
  return name(await git('remote', 'get-url', remote)) !== name(originUrl)
}

/** Checks `origin`, the pushed commits and the owner's answer about a copy; it never pushes. */
export async function cloudStartSource(
  runtime: CloudStartRuntime,
  request: CloudStartRequest,
  account: CloudStartAccount
): Promise<
  { ok: true; source: CloudStartSource; copy?: string } | { ok: false; problem: CloudStartProblem }
> {
  const repo = await runtime.showRepo(request.repo)
  if (repo.connectionId || getRepoExecutionHostId(repo) !== LOCAL_EXECUTION_HOST_ID) {
    throw new Error('A cloud run needs the project on a computer that runs Orca.')
  }
  if (isFolderRepo(repo)) {
    throw new Error('A cloud run needs a Git repository.')
  }
  const workspace = request.worktree
    ? await runtime.parts.catalog.showManagedWorktree(request.worktree)
    : undefined
  // The answer about a copy is the project's, so the code must be too.
  if (workspace && workspace.repoId !== repo.id) {
    throw new Error('This workspace belongs to another project.')
  }
  const cwd = workspace?.path ?? repo.path
  const git: Git = async (...args) => (await gitExecFileAsync(args, { cwd })).stdout.trim()

  const consent = repo.cloudCopyConsent?.[account.accountKey]
  const needsOwner = {
    ok: false as const,
    problem: {
      code: 'cloud_copy_needs_owner' as const,
      account: account.account.label,
      accountKey: account.accountKey
    }
  }
  const newBase = workspace
    ? null
    : (request.baseBranch ?? repo.worktreeBaseRef ?? (await getDefaultBaseRefAsync(repo.path)))
  const tip = (): Promise<string> =>
    git('rev-parse', '--verify', '--end-of-options', `${newBase ?? 'HEAD'}^{commit}`)

  const origin = await git('remote', 'get-url', 'origin').catch(() => '')
  if (parseGitHubRemoteIdentity(origin)?.host !== 'github.com') {
    return consent === 'allowed'
      ? { ok: true, source: { source: 'copy', commit: await tip() } }
      : needsOwner
  }

  const base = workspace ? workspace.baseRef : newBase
  const remote =
    (base ? await remoteOf(git, base) : null) ?? (workspace ? await remoteOf(git, 'HEAD') : null)
  if (remote && (await isOtherRepository(git, remote, origin))) {
    return { ok: false, problem: { code: 'cloud_origin_mismatch', remote } }
  }
  // An account that can't reach `origin` gets a copy, and after an old "yes" without asking.
  const clone = (await git('worktree', 'list', '--porcelain'))
    .split('\n')
    .flatMap((line) => (line.startsWith('worktree ') ? [line.slice('worktree '.length)] : []))
  const mayCopy = await claudeMayUploadUnasked(account.accountHome, [repo.path, cwd, ...clone])
  const state = getStructuredAgentSessionHost()?.deps.journalDatabase.stateDirectory
  const asked =
    state !== undefined &&
    (await copyWasNeeded(cloudChatThreadsDirectory(state), account.accountKey, repo.path))
  if (consent !== 'allowed' && (mayCopy || asked)) {
    return needsOwner
  }

  // A stale list of `origin`'s branches could call commits pushed that are gone from there.
  await gitExecFileAsync(['fetch', '--prune', '--no-tags', 'origin'], {
    cwd,
    timeout: FETCH_TIMEOUT_MS
  }).catch(() => {
    throw new Error('Orca couldn’t reach `origin` to check which commits are on GitHub.')
  })
  const head = await tip()
  // A commit git ties to no branch, as a fork's pull request gives, may live only on its remote.
  if (!remote) {
    const holders = (
      await git('for-each-ref', `--contains=${head}`, '--format=%(refname)', 'refs/remotes')
    )
      .split('\n')
      .filter(Boolean)
    if (holders.length > 0 && !holders.some((ref) => ref.startsWith('refs/remotes/origin/'))) {
      const other = holders[0].slice('refs/remotes/'.length).split('/')[0]
      if (await isOtherRepository(git, other, origin)) {
        return { ok: false, problem: { code: 'cloud_origin_mismatch', remote: other } }
      }
    }
  }
  const missing = new Set(
    (await git('rev-list', head, '--not', '--remotes=origin')).split('\n').filter(Boolean)
  )
  const commits = missing.size
  // Along first parents only: past a merge, the other side is not this branch's own work.
  const own = await git('rev-list', '--first-parent', `--max-count=${commits + 1}`, head)
  const commit = own.split('\n').find((line) => line && !missing.has(line))
  if (!commit) {
    throw new Error(
      '`origin` has none of this branch’s commits yet. Push it first, then check again.'
    )
  }
  const uncommittedChanges = Boolean(workspace && (await git('status', '--porcelain')))
  if ((commits > 0 || uncommittedChanges) && !request.acceptUnpushed) {
    return {
      ok: false,
      problem: {
        code: 'cloud_commits_not_pushed',
        commits,
        uncommittedChanges,
        startCommit: commit
      }
    }
  }
  // Claude Code would copy without a word, or not: a patch comes back right from either.
  if (consent === 'allowed' && mayCopy) {
    return { ok: true, source: { source: 'copy', commit: head } }
  }
  return {
    ok: true,
    source: { source: 'github', commit },
    ...(consent === 'allowed' ? { copy: head } : {})
  }
}
