import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeAppEnvironment } from '../../../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { isLaunchAccountFenced } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import type { Store } from '../../../persistence/loading-store/store'
import { createSettings } from '../runtime-home-settings-test-fixtures'
import {
  createCodexAccountRecord,
  createCodexAuthJson,
  createManagedAuth,
  createStore,
  setupRuntimeHomeTest,
  teardownRuntimeHomeTest,
  testState
} from '../runtime-home-service-test-harness'

vi.mock('electron', () => ({ app: { getPath: () => testState.userDataDir } }))
beforeEach(() => installFakeAppEnvironment({ getPath: () => testState.userDataDir }))
vi.mock(import('node:os'), async (importOriginal) => ({
  ...(await importOriginal()),
  homedir: () => testState.fakeHomeDir
}))

function asStore(store: ReturnType<typeof createStore>): Store {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the runtime-home service reads only getSettings and updateSettings, which the double implements.
  return store as unknown as Store
}

describe('a chat on its own Codex account', () => {
  beforeEach(() => setupRuntimeHomeTest())
  afterEach(() => teardownRuntimeHomeTest())

  async function service() {
    const home = (id: string) =>
      createManagedAuth(testState.userDataDir, id, createCodexAuthJson(`${id}@x.io`, id, id))
    const work = createCodexAccountRecord('work', 'work@x.io', 'work', home('work'))
    const side = createCodexAccountRecord('side', 'side@x.io', 'side', home('side'))
    const store = createStore(
      createSettings({
        codexManagedAccounts: [work, side],
        activeCodexManagedAccountId: 'work',
        activeCodexManagedAccountIdsByRuntime: { host: 'work', wsl: {} }
      })
    )
    const { CodexRuntimeHomeService } = await import('../../runtime-home-service')
    return {
      runtime: new CodexRuntimeHomeService(asStore(store)),
      store,
      work,
      side
    }
  }

  it("launches in that account's home and leaves the host's selection alone", async () => {
    const { runtime, store, side } = await service()
    store.updateSettings.mockClear()
    await expect(
      runtime.prepareForCodexLaunchAsync(undefined, undefined, {
        chatAccountId: 'side'
      })
    ).resolves.toBe(side.managedHomePath)
    await expect(
      runtime.resolveHostCodexHomePathForLaunchReadOnlyNonBlocking(undefined, 'side')
    ).resolves.toBe(side.managedHomePath)
    expect(store.updateSettings).not.toHaveBeenCalled()
    expect(store.getSettings().activeCodexManagedAccountIdsByRuntime?.host).toBe('work')
  })

  it('replays a start only on the login it first launched on', async () => {
    const { runtime, side } = await service()
    // Setup resets modules; the service's own epoch map is the one to advance.
    const { replaceCodexAuth } = await import('../../../codex/structured/launch/codex-auth-epoch')
    const options = { chatAccountId: 'side', reusePreparedLaunch: true }
    await expect(
      runtime.prepareForCodexLaunchAsync(undefined, undefined, options)
    ).rejects.toSatisfy(isLaunchAccountFenced)
    await runtime.prepareForCodexLaunchAsync(undefined, undefined, { chatAccountId: 'side' })

    const assertHome = vi.fn()
    await expect(
      runtime.prepareForCodexLaunchAsync(undefined, undefined, { ...options, assertHome })
    ).resolves.toBe(side.managedHomePath)
    expect(assertHome).toHaveBeenCalledWith(side.managedHomePath)

    await expect(
      runtime.prepareForCodexLaunchAsync(undefined, undefined, {
        ...options,
        assertHome: () => replaceCodexAuth(side.managedHomePath, async () => undefined)
      })
    ).rejects.toSatisfy(isLaunchAccountFenced)
  })

  it('runs System default in the real ~/.codex and refuses an account the host lacks', async () => {
    const { runtime } = await service()
    await expect(
      runtime.resolveHostCodexHomePathForLaunchReadOnlyNonBlocking(undefined, 'system')
    ).resolves.toBeNull()
    await expect(
      runtime.prepareForCodexLaunchAsync(undefined, undefined, {
        chatAccountId: 'system'
      })
    ).resolves.toBeNull()
    await expect(
      runtime.resolveHostCodexHomePathForLaunchReadOnlyNonBlocking(undefined, 'gone')
    ).rejects.toThrow(/isn't on this host/)
  })
})
