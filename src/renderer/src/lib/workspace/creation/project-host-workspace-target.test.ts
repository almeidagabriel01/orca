import { describe, expect, it } from 'vitest'
import {
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId,
  toSshExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import type { Project, ProjectHostSetup } from '../../../../../shared/project/project-types'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { resolveWorkspaceCreationTarget } from './project-host-workspace-target'

const VPS = 'runtime:vps' as const

function repo(id: string, executionHostId: Repo['executionHostId']): Repo {
  return {
    id,
    path: `/src/${id}`,
    displayName: 'app',
    badgeColor: '',
    addedAt: 0,
    executionHostId
  }
}

function setup(id: string, repoId: string, hostId: ProjectHostSetup['hostId']): ProjectHostSetup {
  return {
    id,
    projectId: 'p',
    hostId,
    repoId,
    path: `/src/${repoId}`,
    displayName: 'app',
    setupState: 'ready',
    setupMethod: 'legacy-repo',
    createdAt: 0,
    updatedAt: 0
  }
}

const project: Project = {
  id: 'p',
  displayName: 'app',
  badgeColor: '',
  sourceRepoIds: [],
  createdAt: 0,
  updatedAt: 0
}

const base = {
  eligibleRepos: [repo('mac-repo', 'local'), repo('vps-repo', VPS)],
  projects: [project],
  projectHostSetups: [setup('s-mac', 'mac-repo', 'local'), setup('s-vps', 'vps-repo', VPS)],
  projectRunHostIds: { p: VPS }
}

function hostOf(input: Parameters<typeof resolveWorkspaceCreationTarget>[0]): string | null {
  const resolution = resolveWorkspaceCreationTarget(input)
  return resolution.status === 'ready' ? resolution.target.hostId : null
}

describe('resolveWorkspaceCreationTarget run-on preference', () => {
  it('sends a seeded repo (sidebar +, palette) to the preferred host', () => {
    expect(hostOf({ ...base, initialRepoId: 'mac-repo' })).toBe(VPS)
    expect(hostOf({ ...base, activeRepoId: 'mac-repo', focusedHostScope: 'local' })).toBe(VPS)
  })

  it('keeps a repo picked in the dialog and explicit host picks', () => {
    expect(hostOf({ ...base, draftRepoId: 'mac-repo' })).toBe('local')
    expect(hostOf({ ...base, projectId: 'p', hostId: 'local' })).toBe('local')
    expect(hostOf({ ...base, projectHostSetupId: 's-mac' })).toBe('local')
  })

  it('beats the focused host scope when only the project is named', () => {
    expect(hostOf({ ...base, projectId: 'p', focusedHostScope: 'local' })).toBe(VPS)
  })

  it('falls through when the preferred host is unreachable or stale', () => {
    const actionableHostIds = new Set(['local'] as const)
    expect(hostOf({ ...base, initialRepoId: 'mac-repo', actionableHostIds })).toBe('local')
    expect(hostOf({ ...base, projectId: 'p', projectRunHostIds: { p: 'ssh:gone' } })).toBe('local')
  })

  it('uses the global default when the project has none, and the project value over it', () => {
    const { projectRunHostIds: _unset, ...noProject } = base
    const input = {
      ...noProject,
      projectId: 'p',
      focusedHostScope: 'local' as const
    }
    expect(hostOf({ ...input, heavyRunHostDefault: VPS })).toBe(VPS)
    expect(
      hostOf({
        ...noProject,
        initialRepoId: 'mac-repo',
        heavyRunHostDefault: VPS
      })
    ).toBe(VPS)
    expect(hostOf({ ...input, heavyRunHostDefault: null })).toBe('local')
    expect(
      hostOf({
        ...input,
        projectRunHostIds: { p: 'local' },
        heavyRunHostDefault: VPS
      })
    ).toBe('local')
  })

  it('falls back to the global default when the project host lacks the project', () => {
    expect(
      hostOf({
        ...base,
        projectId: 'p',
        projectRunHostIds: { p: 'ssh:gone' },
        heavyRunHostDefault: VPS,
        focusedHostScope: 'local'
      })
    ).toBe(VPS)
  })
})

const REMOTE_SERVER_HOST = toRuntimeExecutionHostId('devbox-gpu')
const REMOTE_SSH_HOST = toSshExecutionHostId('prod-builder')

function makeRepo(overrides: Partial<Repo> & Pick<Repo, 'id' | 'path'>): Repo {
  return {
    displayName: overrides.id,
    badgeColor: '#666666',
    addedAt: 1,
    ...overrides
  }
}

function makeSetup(
  overrides: Partial<ProjectHostSetup> &
    Pick<ProjectHostSetup, 'id' | 'projectId' | 'hostId' | 'repoId' | 'path'>
): ProjectHostSetup {
  return {
    displayName: overrides.repoId,
    setupState: 'ready',
    setupMethod: 'imported-existing-folder',
    createdAt: 1,
    updatedAt: 1,
    ...overrides
  }
}

describe('resolveWorkspaceCreationTarget', () => {
  const projectOrca: Project = {
    id: 'github:stablyai/orca',
    displayName: 'orca',
    badgeColor: '#111111',
    sourceRepoIds: ['repo-orca-local', 'repo-orca-remote', 'repo-orca-ssh'],
    createdAt: 1,
    updatedAt: 1
  }
  const actionableHostIds = new Set<ExecutionHostId>([
    LOCAL_EXECUTION_HOST_ID,
    REMOTE_SERVER_HOST,
    REMOTE_SSH_HOST
  ])

  it('preserves activeHostId in Automatic mode when local and remote hosts share a repo id', () => {
    const sharedLocal = makeRepo({
      id: 'shared-repo-id',
      path: '/Users/dev/orca',
      executionHostId: LOCAL_EXECUTION_HOST_ID
    })
    const sharedRemote = makeRepo({
      id: 'shared-repo-id',
      path: '/home/dev/orca',
      executionHostId: REMOTE_SERVER_HOST
    })
    const sharedSetups = [
      makeSetup({
        id: 'shared-local-setup',
        projectId: projectOrca.id,
        hostId: LOCAL_EXECUTION_HOST_ID,
        repoId: 'shared-repo-id',
        path: sharedLocal.path
      }),
      makeSetup({
        id: 'shared-remote-setup',
        projectId: projectOrca.id,
        hostId: REMOTE_SERVER_HOST,
        repoId: 'shared-repo-id',
        path: sharedRemote.path
      })
    ]

    const result = resolveWorkspaceCreationTarget({
      eligibleRepos: [sharedLocal, sharedRemote],
      projects: [projectOrca],
      projectHostSetups: sharedSetups,
      activeRepoId: 'shared-repo-id',
      activeHostId: REMOTE_SERVER_HOST,
      focusedHostScope: 'all',
      preferredHostId: null,
      actionableHostIds
    })

    expect(result.status).toBe('ready')
    if (result.status === 'ready') {
      expect(result.target.hostId).toBe(REMOTE_SERVER_HOST)
      expect(result.target.projectHostSetupId).toBe('shared-remote-setup')
    }
  })

  it('keeps preferredHostId ahead of activeHostId when draftRepoId is shared across hosts', () => {
    const sharedLocal = makeRepo({
      id: 'shared-repo-id',
      path: '/Users/dev/orca',
      executionHostId: LOCAL_EXECUTION_HOST_ID
    })
    const sharedRemote = makeRepo({
      id: 'shared-repo-id',
      path: '/home/dev/orca',
      executionHostId: REMOTE_SERVER_HOST
    })
    const sharedSetups = [
      makeSetup({
        id: 'shared-local-setup',
        projectId: projectOrca.id,
        hostId: LOCAL_EXECUTION_HOST_ID,
        repoId: 'shared-repo-id',
        path: sharedLocal.path
      }),
      makeSetup({
        id: 'shared-remote-setup',
        projectId: projectOrca.id,
        hostId: REMOTE_SERVER_HOST,
        repoId: 'shared-repo-id',
        path: sharedRemote.path
      })
    ]

    const result = resolveWorkspaceCreationTarget({
      eligibleRepos: [sharedLocal, sharedRemote],
      projects: [projectOrca],
      projectHostSetups: sharedSetups,
      draftRepoId: 'shared-repo-id',
      activeHostId: LOCAL_EXECUTION_HOST_ID,
      focusedHostScope: 'all',
      preferredHostId: REMOTE_SERVER_HOST,
      actionableHostIds
    })

    expect(result.status).toBe('ready')
    if (result.status === 'ready') {
      expect(result.target.hostId).toBe(REMOTE_SERVER_HOST)
      expect(result.target.projectHostSetupId).toBe('shared-remote-setup')
    }

    // When the preferred host is unreachable, the reachable copy of the same shared repo id must still win.
    const fallbackResult = resolveWorkspaceCreationTarget({
      eligibleRepos: [sharedLocal, sharedRemote],
      projects: [projectOrca],
      projectHostSetups: sharedSetups,
      draftRepoId: 'shared-repo-id',
      activeHostId: LOCAL_EXECUTION_HOST_ID,
      focusedHostScope: 'all',
      preferredHostId: REMOTE_SERVER_HOST,
      actionableHostIds: new Set<ExecutionHostId>([LOCAL_EXECUTION_HOST_ID])
    })

    expect(fallbackResult.status).toBe('ready')
    if (fallbackResult.status === 'ready') {
      expect(fallbackResult.target.hostId).toBe(LOCAL_EXECUTION_HOST_ID)
      expect(fallbackResult.target.projectHostSetupId).toBe('shared-local-setup')
    }
  })
})
