import { describe, expect, it } from 'vitest'
import { translate } from '@/i18n/i18n'
import type { Repo } from '#shared/repository/repo-types'
import { projectHostSetupProjectionFromRepos } from '#shared/project/host-setup/project-host-setup-projection'
import {
  countSettingsCheckoutMachines,
  formatSettingsCheckoutMachineList,
  groupSettingsCheckoutsByHost
} from './settings-checkout-list'
import {
  buildSettingsProjectList,
  getSettingsEntryHostSelection,
  getSettingsProjectHostRepo
} from './settings-project-list'

describe('project settings pane with a host chosen in Settings', () => {
  const identity = {
    canonicalKey: 'github.com/acme/app',
    remoteName: 'origin',
    remoteUrl: 'git@github.com:acme/app.git'
  }
  const row = (id: string, path: string, extra: Partial<Repo>): Repo => ({
    id,
    path,
    displayName: 'app',
    badgeColor: '',
    addedAt: 0,
    kind: 'git',
    gitRemoteIdentity: identity,
    ...extra
  })
  // One project set up on this machine and on a paired server, each with its own record.
  const machine = row('repo-local', '/Users/me/app', {
    agentLaunchDefaults: { defaultTuiAgent: 'claude', defaultSurface: 'chat' }
  })
  const paired = row('repo-server', '/home/me/app', { executionHostId: 'runtime:env-vps' })

  it("shows only that host's record, never another host's", () => {
    const [project] = buildSettingsProjectList([machine, paired])
    expect(project.setups).toHaveLength(2)
    const pick = (repos: Repo[]) => {
      const selection = getSettingsEntryHostSelection(project, {}, {}, 'runtime:env-vps')
      return getSettingsProjectHostRepo(project, repos, selection.hostId, selection.setupId)
    }
    expect(pick([machine, paired])).toBe(paired)
    // The paired host's row not loaded yet: nothing, not this machine's row.
    expect(pick([machine])).toBeUndefined()
  })
})

const upstream = { owner: 'example', repo: 'orca' }
const local: Repo = {
  id: 'orca',
  path: '/code/orca',
  displayName: 'orca',
  badgeColor: '',
  addedAt: 0,
  upstream
}
const clone = { ...local, id: 'orca-2', path: 'C:/Code/orca-2' }
const ssh = { ...local, id: 'remote', path: '/home/dev/orca', connectionId: 'devbox' }
const server: Repo = {
  ...local,
  id: 'server',
  path: '/srv/orca',
  executionHostId: 'runtime:server'
}

describe('settings checkout machine counts', () => {
  it('folds SSH and servers into one remote count and lists each machine', () => {
    const remotes = ['vm-c', 'vm-a', 'vm-b', 'vm-d', 'vm-e', 'vm-f'].map((name, index) => ({
      ...server,
      id: `server-${index}`,
      path: `/srv/orca-${index}`,
      executionHostId: `runtime:${name}` as const
    }))
    const repos = [
      local,
      clone,
      ssh,
      server,
      { ...server, id: 'server-2', path: '/srv/orca-2' },
      ...remotes
    ]
    const groups = groupSettingsCheckoutsByHost(projectHostSetupProjectionFromRepos(repos).setups)
    const labels = groups.map((group) =>
      group[0].hostId === 'local' ? 'This computer' : group[0].hostId.split(':')[1]
    )

    const counts = countSettingsCheckoutMachines(groups, labels)

    expect(counts.map(({ kind, count }) => [kind, count])).toEqual([
      ['local', 2],
      ['remote', 9]
    ])
    expect(formatSettingsCheckoutMachineList(counts[0], translate)).toBe('This computer (2)')
    expect(formatSettingsCheckoutMachineList(counts[1], translate)).toBe(
      '9 checkouts: devbox, server (2), vm-a, vm-b, vm-c, +3 more'
    )
  })
})
