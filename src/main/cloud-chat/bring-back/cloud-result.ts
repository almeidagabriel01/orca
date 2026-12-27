// Brings a cloud result into its workspace in two steps: without `apply` it only says what would
// change. With it, the same checks run again on a fresh read, and nothing happens unless the result
// is still the one shown. A branch run returns by branch and a copy by patch, never the other way.

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  AgentSessionCloudRun,
  CloudBringBackResult
} from '#shared/agent-launch/cloud/cloud-run-contract'
import {
  readCloudReport,
  refused,
  reportedBranch,
  reportedPatch,
  type CloudEventsReader
} from './cloud-result-report'
import {
  changesBetween,
  fastForward,
  gitIn,
  NO_HOOKS,
  pathsUnlike,
  previewCommit,
  succeeds,
  uncommittedPaths,
  unsafePath,
  type CloudChangeSet,
  type GitRun
} from './cloud-result-git'

const MAX_PATHS = 50

const counts = ({ paths, added, removed }: CloudChangeSet) => ({
  files: paths.length,
  added,
  removed
})

async function bringBranch(
  git: GitRun,
  { name, commit }: { name: string; commit: string },
  apply: string | undefined
): Promise<CloudBringBackResult> {
  // `--branch` expands `@{-1}` to another name, so the answer must be the name itself.
  const checked = await git(['check-ref-format', '--branch', name]).catch(() => '')
  if (name.startsWith('-') || checked.trim() !== name) {
    return refused('unreadable')
  }
  const tracking = `refs/remotes/origin/${name}`
  const fetch = ['fetch', '--no-tags', '--no-recurse-submodules', 'origin']
  const fetched = await succeeds(
    git([...fetch, `+refs/heads/${name}:${tracking}`], {
      useConfiguredSshCommandForNetwork: true
    })
  )
  if (!fetched) {
    return refused('unreadable')
  }
  const branch = `origin/${name}`
  if ((await git(['rev-parse', '--verify', `${tracking}^{commit}`])).trim() !== commit) {
    return refused('result_changed', { branch })
  }
  const base = (await git(['rev-parse', 'HEAD'])).trim()
  const contains = (older: string, newer: string): Promise<boolean> =>
    succeeds(git(['merge-base', '--is-ancestor', older, newer]))
  if (await contains(commit, base)) {
    return refused('no_changes', { branch })
  }
  const dirty = await uncommittedPaths(git)
  if (dirty.length > 0 || !(await contains(base, commit))) {
    return refused('workspace_changed', { branch, paths: dirty.slice(0, MAX_PATHS) })
  }
  const changes = await changesBetween(git, base, commit)
  if (changes.unsafe.length > 0) {
    return refused('unsafe', { branch, paths: changes.unsafe.slice(0, MAX_PATHS) })
  }
  const preview = await previewCommit(git, `${commit}^{tree}`, base)
  const result = { kind: 'branch' as const, name, commit, preview, base, ...counts(changes) }
  if (apply === undefined) {
    return { ...result, applied: false }
  }
  if (apply !== commit) {
    return refused('result_changed', { branch })
  }
  const inTheWay = await fastForward(git, commit)
  return inTheWay
    ? refused('workspace_changed', { branch, paths: inTheWay.slice(0, MAX_PATHS) })
    : { ...result, applied: true }
}

/** The tree the patch makes of HEAD, built in an index of its own; null when it doesn't apply. */
async function patchedTree(git: GitRun, patch: string): Promise<string | null> {
  const folder = await mkdtemp(join(tmpdir(), 'orca-cloud-index-'))
  try {
    const own = {
      env: { ...process.env, GIT_INDEX_FILE: join(folder, 'index') },
      privateIndexOnly: true
    }
    await git(['read-tree', 'HEAD'], own)
    if (
      !(await succeeds(
        git(['apply', '--cached', '--whitespace=nowarn', '-'], withInput(patch, own))
      ))
    ) {
      return null
    }
    return (await git(['write-tree'], own)).trim()
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

const withInput = <Options extends object>(stdin: string, options?: Options) => ({
  ...options,
  stdin
})

async function bringPatch(
  git: GitRun,
  { patch, sha256 }: { patch: string; sha256: string },
  apply: string | undefined
): Promise<CloudBringBackResult> {
  // Parsed only: no path is used before git has listed it.
  const listed = await git(['apply', '--numstat', '-z', '-'], withInput(patch)).catch(() => null)
  const named = listed?.split('\0').flatMap((line) => line.split('\t')[2] || []) ?? []
  if (named.some(unsafePath)) {
    return refused('unsafe', { paths: named.filter(unsafePath).slice(0, MAX_PATHS) })
  }
  const base = (await git(['rev-parse', 'HEAD'])).trim()
  const tree = await patchedTree(git, patch)
  if (!tree) {
    // Only to say why: this check guesses at line offsets, so it never stops a patch that applies.
    const reverse = ['apply', '--reverse', '--check', '--whitespace=nowarn', '-']
    return (await succeeds(git(reverse, withInput(patch))))
      ? refused('no_changes')
      : refused('does_not_apply')
  }
  const changes = await changesBetween(git, base, tree)
  if (changes.unsafe.length > 0) {
    return refused('unsafe', { paths: changes.unsafe.slice(0, MAX_PATHS) })
  }
  const unlike = await pathsUnlike(git, tree)
  if (!changes.paths.some((path) => unlike.has(path))) {
    return refused('no_changes')
  }
  const touched = new Set(changes.paths)
  const inTheWay = (await uncommittedPaths(git)).filter((path) => touched.has(path))
  if (inTheWay.length > 0) {
    return refused('workspace_changed', { paths: inTheWay.slice(0, MAX_PATHS) })
  }
  const check = ['apply', '--index', '--check', '--whitespace=nowarn', '-']
  if (!(await succeeds(git(check, withInput(patch))))) {
    return refused('does_not_apply')
  }
  const preview = await previewCommit(git, tree, base)
  const result = { kind: 'patch' as const, sha256, preview, base, ...counts(changes) }
  if (apply === undefined) {
    return { ...result, applied: false }
  }
  if (apply !== sha256) {
    return refused('result_changed')
  }
  const blocked = await fastForward(git, preview, ['--no-verify-signatures'])
  if (blocked) {
    return blocked.length > 0
      ? refused('workspace_changed', { paths: blocked.slice(0, MAX_PATHS) })
      : refused('does_not_apply')
  }
  // HEAD goes back, so the changes stay uncommitted. Had someone committed on top meanwhile, git
  // refuses this and their commit stays.
  await succeeds(git([...NO_HOOKS, 'update-ref', 'HEAD', base, preview]))
  return { ...result, applied: true }
}

export type CloudResultRequest = {
  run: Pick<AgentSessionCloudRun, 'source' | 'commit'>
  /** The cloud's own session id. */
  sessionId: string
  workspace: string
  read: CloudEventsReader
  /** Why this computer's login may not read the session; asked before anything is read. */
  accountProblem: () => Promise<string | null>
  apply?: string
}

export async function bringBackCloudResult({
  run,
  sessionId,
  workspace,
  read,
  accountProblem,
  apply
}: CloudResultRequest): Promise<CloudBringBackResult> {
  if (await accountProblem()) {
    return refused('account_changed')
  }
  const report = await readCloudReport(read, sessionId, run)
  if (report.kind === 'refused') {
    return report
  }
  // Git ignores patched paths outside the folder it runs in, so it runs at the repository's root.
  const root = await gitIn(workspace)(['rev-parse', '--show-toplevel']).catch(() => null)
  if (root === null) {
    return refused('does_not_apply')
  }
  const git = gitIn(root.trim())
  if (run.source === 'github') {
    const branch = reportedBranch(report)
    return branch ? bringBranch(git, branch, apply) : refused('unreadable')
  }
  const patch = reportedPatch(report)
  return 'kind' in patch ? patch : bringPatch(git, patch, apply)
}
