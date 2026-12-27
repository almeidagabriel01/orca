// The git side of a result. Every name, id and patch here comes from the cloud: it reaches git as one
// checked argument or on standard input, never as part of a command line.

import { gitExecFileAsync } from '../../git/command-runner/git-exec-file'
import type { GitExecOptions } from '../../git/command-runner/git-exec-options'

export type GitRun = (args: string[], options?: Omit<GitExecOptions, 'cwd'>) => Promise<string>

export const gitIn =
  (cwd: string): GitRun =>
  async (args, options) =>
    String((await gitExecFileAsync(args, { cwd, ...options })).stdout)

export const succeeds = (run: Promise<string>): Promise<boolean> =>
  run.then(
    () => true,
    () => false
  )

const LINK_MODE = '120000'
const SUBMODULE_MODE = '160000'

export const unsafePath = (path: string): boolean =>
  path.split('/').some((part) => part === '' || part === '..' || part.toLowerCase() === '.git')

const fields = (output: string): string[] => output.split('\0').filter(Boolean)

export type CloudChangeSet = {
  paths: string[]
  /** Links, submodules and paths that leave the workspace: never brought. */
  unsafe: string[]
  added: number
  removed: number
}

export async function changesBetween(
  git: GitRun,
  base: string,
  target: string
): Promise<CloudChangeSet> {
  const diff = ['diff-tree', '-r', '-z', '--no-renames']
  const raw = fields(await git([...diff, '--raw', base, target]))
  const paths: string[] = []
  const unsafe: string[] = []
  for (let at = 0; at < raw.length; at += 2) {
    const mode = raw[at]!.split(' ')[1]
    const path = raw[at + 1]!
    paths.push(path)
    if (mode === LINK_MODE || mode === SUBMODULE_MODE || unsafePath(path)) {
      unsafe.push(path)
    }
  }
  let added = 0
  let removed = 0
  for (const line of fields(await git([...diff, '--numstat', base, target]))) {
    // A binary file counts no lines.
    const [plus, minus] = line.split('\t')
    added += Number(plus) || 0
    removed += Number(minus) || 0
  }
  return { paths, unsafe, added, removed }
}

/** Every file with a change nobody committed, new ones included; ignored files aren't listed. */
export async function uncommittedPaths(git: GitRun): Promise<string[]> {
  const status = await git(['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all'])
  return fields(status).map((entry) => entry.slice(3))
}

const PREVIEW_AUTHOR = {
  GIT_AUTHOR_NAME: 'Orca',
  GIT_AUTHOR_EMAIL: 'orca@localhost',
  GIT_COMMITTER_NAME: 'Orca',
  GIT_COMMITTER_EMAIL: 'orca@localhost'
}

/** A commit no branch holds, `tree` on `base`: the diff viewer reads it, and git drops it in time. */
export async function previewCommit(git: GitRun, tree: string, base: string): Promise<string> {
  const commit = await git(['commit-tree', tree, '-p', base, '-m', 'Cloud result'], {
    env: { ...process.env, ...PREVIEW_AUTHOR }
  })
  return commit.trim()
}
