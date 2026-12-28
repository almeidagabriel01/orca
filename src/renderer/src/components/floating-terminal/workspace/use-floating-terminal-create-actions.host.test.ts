// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDefaultSettings } from '#shared/orca-profiles/constants'
import { FLOATING_TERMINAL_WORKTREE_ID } from '#shared/workspace/identity/floating-workspace-id'
import type { PublicKnownRuntimeEnvironment } from '#shared/remote-runtime/host-catalog/runtime-environments'
import type { RuntimeEnvironmentStatus } from '#shared/remote-runtime/host-status/runtime-host-status'
import {
  MIN_COMPATIBLE_RUNTIME_CLIENT_VERSION,
  RUNTIME_PROTOCOL_VERSION
} from '#shared/remote-runtime/protocol/protocol-version'
import { createTestStore, seedStore } from '@/store/testing/app-store-test-fixture'

vi.mock('@/runtime/rpc/calls/runtime-rpc-call', async (importOriginal) =>
  (
    await import('@/runtime/workspace-layout/testing/layout-apply-test-transport.test-fixture')
  ).runtimeRpcClientWithLayoutApply(await importOriginal())
)

const storeBox = vi.hoisted(() => {
  const box: { store: unknown } = { store: null }
  return box
})

vi.mock('sonner', () => ({
  toast: { info: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn(), message: vi.fn() }
}))

vi.mock('@/store/index', () => ({
  get useAppStore() {
    return storeBox.store
  }
}))

vi.mock('@/lib/pane-manager/pane-focus/focus-terminal-tab-surface', () => ({
  focusTerminalTabSurface: vi.fn()
}))

const SERVER = 'runtime:env-1'

function serverStatus(hostPlatform: NodeJS.Platform): Map<string, RuntimeEnvironmentStatus> {
  return new Map([
    [
      'env-1',
      {
        checkedAt: 1,
        snapshot: {
          environmentId: 'env-1',
          pairingRevision: 1,
          sequence: 1,
          checkedAt: 1,
          status: null,
          verification: 'verified',
          transport: 'ready'
        },
        status: {
          runtimeId: 'rt',
          rendererGraphEpoch: 0,
          graphStatus: 'ready',
          authoritativeWindowId: null,
          liveTabCount: 0,
          liveLeafCount: 0,
          runtimeProtocolVersion: RUNTIME_PROTOCOL_VERSION,
          minCompatibleRuntimeClientVersion: MIN_COMPATIBLE_RUNTIME_CLIENT_VERSION,
          hostPlatform
        }
      }
    ]
  ])
}

const SERVER_ENVIRONMENT: PublicKnownRuntimeEnvironment = {
  id: 'env-1',
  name: 'Dev box',
  createdAt: 1,
  updatedAt: 1,
  lastUsedAt: null,
  runtimeId: null,
  endpoints: [{ id: 'ws', kind: 'websocket', label: 'WebSocket', endpoint: 'ws://host' }],
  preferredEndpointId: 'ws'
}

function pairedServer(hostPlatform: NodeJS.Platform): Parameters<typeof seedStore>[1] {
  return {
    runtimeEnvironments: [SERVER_ENVIRONMENT],
    runtimeStatusByEnvironmentId: serverStatus(hostPlatform)
  }
}

async function launchCodexOnServer(): Promise<void> {
  const { launchAgentInNewTabWithOutcome } =
    await import('@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab')
  launchAgentInNewTabWithOutcome({
    requestId: 'request-1',
    agent: 'codex',
    worktreeId: FLOATING_TERMINAL_WORKTREE_ID,
    workspaceExecutionHostId: SERVER,
    requestedSurface: 'terminal'
  })
}

async function floatingCreateActions(seed: Parameters<typeof seedStore>[1] = {}) {
  const store = createTestStore()
  storeBox.store = store
  seedStore(store, { settings: getDefaultSettings('/tmp'), ...seed })
  const { floatingTerminalCreateActions } = await import('./use-floating-terminal-create-actions')
  const { chooseFloatingWorkspaceHost } =
    await import('@/store/workspaces/floating/floating-workspace-host')
  chooseFloatingWorkspaceHost('local')
  return { store, actions: floatingTerminalCreateActions, choose: chooseFloatingWorkspaceHost }
}

/** The paired server the tab's pane would start its terminal on; null is this computer. */
async function paneServer(store: ReturnType<typeof createTestStore>, tabId: string) {
  const { resolveTerminalPaneOwnerContext } =
    await import('@/components/terminal-pane/host-state/terminal-pane-owner-context')
  const { resolveTerminalWorktreeRoute } =
    await import('@/lib/workspace/ownership/terminal-worktree-route')
  const state = store.getState()
  const owner = resolveTerminalPaneOwnerContext(
    state,
    FLOATING_TERMINAL_WORKTREE_ID,
    tabId,
    resolveTerminalWorktreeRoute(state, FLOATING_TERMINAL_WORKTREE_ID)
  )
  return owner.unresolved ? 'unresolved' : owner.runtimeEnvironmentId
}

function floatingTabs(store: ReturnType<typeof createTestStore>) {
  return store.getState().tabsByWorktree[FLOATING_TERMINAL_WORKTREE_ID] ?? []
}

describe('floating workspace tabs on a paired server', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'api', { configurable: true, value: {} })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('starts a terminal on the picked server and keeps the default one on this computer', async () => {
    const { store, actions, choose } = await floatingCreateActions(pairedServer('linux'))

    actions.createFloatingTerminalTab()
    choose(SERVER)
    actions.createFloatingTerminalTab()

    const [local, remote] = floatingTabs(store)
    expect(await paneServer(store, local.id)).toBeNull()
    expect(await paneServer(store, remote.id)).toBe('env-1')
  })

  it('opens nothing, instead of a local terminal, while the picked server is unreachable', async () => {
    const { store, actions, choose } = await floatingCreateActions({
      runtimeEnvironments: [SERVER_ENVIRONMENT]
    })

    choose(SERVER)
    actions.createFloatingTerminalTab()

    expect(floatingTabs(store)).toHaveLength(0)
  })

  it('launches an agent in a terminal on the named server', async () => {
    const { store } = await floatingCreateActions(pairedServer('linux'))

    await launchCodexOnServer()

    const [tab] = floatingTabs(store)
    expect(tab.launchAgent).toBe('codex')
    expect(await paneServer(store, tab.id)).toBe('env-1')
    expect(store.getState().pendingStartupByTabId[tab.id]?.launchAgent).toBe('codex')
  })

  it('opens no agent tab while the server has not reported its operating system', async () => {
    const { store } = await floatingCreateActions({ runtimeEnvironments: [SERVER_ENVIRONMENT] })

    await launchCodexOnServer()

    expect(floatingTabs(store)).toHaveLength(0)
  })

  it('reopens a closed server terminal on its server, and keeps it closed while that is unreachable', async () => {
    const { store, actions, choose } = await floatingCreateActions(pairedServer('linux'))
    choose(SERVER)
    actions.createFloatingTerminalTab()
    store.getState().closeTab(floatingTabs(store)[0].id, { reason: 'user' })
    choose('local')
    expect(floatingTabs(store)).toHaveLength(0)

    seedStore(store, { runtimeStatusByEnvironmentId: new Map() })
    store.getState().reopenClosedTab(FLOATING_TERMINAL_WORKTREE_ID)
    expect(floatingTabs(store)).toHaveLength(0)

    seedStore(store, pairedServer('linux'))
    store.getState().reopenClosedTab(FLOATING_TERMINAL_WORKTREE_ID)
    const [reopened] = floatingTabs(store)
    expect(await paneServer(store, reopened.id)).toBe('env-1')
  })
})
