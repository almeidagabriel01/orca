import { expect, it } from 'vitest'
import type { ExecutionHostId } from '../../../../../src/shared/execution-host/execution-host'
import { translate } from '../../../i18n/mobile-i18n'
import {
  buildNewWorkspaceProjectOptions,
  buildNewWorkspaceRunTargetOptions,
  cloudRunBridge,
  getSelectedNewWorkspaceProjectOption
} from './new-workspace-project-targets'

function clone(id: string, project: string, path: string, executionHostId?: ExecutionHostId) {
  return { id, displayName: id, path, executionHostId, upstream: { owner: 'acme', repo: project } }
}

it('offers and keeps the picked clone, whichever other clones its repository has', () => {
  const repos = [
    clone('web', 'web', '/code/web'),
    clone('web-release', 'web', '/code/web-release'),
    clone('web-server', 'web', '/srv/web', 'runtime:box'),
    clone('docs', 'docs', '/code/docs'),
    clone('docs-server', 'docs', '/srv/docs', 'runtime:box')
  ]
  const options = buildNewWorkspaceProjectOptions(repos)

  expect(options.map(({ label, detail }) => [label, detail])).toEqual([
    ['web', '/code/web'],
    ['web-release', '/code/web-release'],
    ['web-server', 'acme/web'],
    ['docs', 'acme/docs']
  ])
  const picked = repos.map((repo) => [
    getSelectedNewWorkspaceProjectOption(options, repo)?.label,
    buildNewWorkspaceRunTargetOptions(repos, repo, translate).map((target) => target.repo.id)
  ])
  expect(picked).toEqual([
    ['web', ['web', 'web-server']],
    ['web-release', ['web-release', 'web-server']],
    ['web-server', ['web', 'web-server']],
    ['docs', ['docs', 'docs-server']],
    ['docs', ['docs', 'docs-server']]
  ])
})

// The cloud reads the local copy with the computer's own CLI: an SSH checkout has none.
it('keeps a cloud run off SSH hosts, moving to another checkout of the project', () => {
  const repos = [
    clone('web-ssh', 'web', '/srv/web', 'ssh:box'),
    clone('web', 'web', '/code/web'),
    clone('api-ssh', 'api', '/srv/api', 'ssh:box')
  ]
  const bridge = (repo: (typeof repos)[number]) =>
    cloudRunBridge(buildNewWorkspaceRunTargetOptions(repos, repo, translate), repo)?.repo.id ?? null

  expect(repos.map(bridge)).toEqual(['web', 'web', null])
})
