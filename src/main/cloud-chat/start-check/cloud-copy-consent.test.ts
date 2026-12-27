import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { RepoUpdate } from '#shared/rpc-contract/projects/repo-params'
import { addLocalRepoFromPath } from '../../ipc/repos/local-repo-registration'
import { Store } from '../../persistence/loading-store/store'
import { closeTestStores, createSqliteTestStore } from '../../persistence/persistence-test-harness'
import { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { saveCloudCopyConsent } from './cloud-copy-consent'

it('keeps the owner’s copy answers per account, across a reload', async () => {
  const path = await mkdtemp(join(tmpdir(), 'orca-cloud-consent-'))
  try {
    const dataFile = join(path, 'profile', 'data.json')
    const store = createSqliteTestStore(Store, { dataFile })
    const runtime = new OrcaRuntimeService(store)
    const added = await addLocalRepoFromPath(store, path, 'folder')
    if ('error' in added) {
      throw new Error(added.error)
    }
    const repo = `id:${added.repo.id}`
    await saveCloudCopyConsent(runtime, { repo, accountKey: 'one', value: 'allowed' })
    await saveCloudCopyConsent(runtime, { repo, accountKey: 'two', value: 'denied' })
    const saved = { one: 'allowed', two: 'denied' }
    expect((await runtime.showRepo(repo)).cloudCopyConsent).toEqual(saved)

    await store.flushPendingOrThrowAsync()
    await closeTestStores()
    const reloaded = createSqliteTestStore(Store, { dataFile })
    expect(reloaded.getRepo(added.repo.id)?.cloudCopyConsent).toEqual(saved)
  } finally {
    await closeTestStores()
    await rm(path, { recursive: true, force: true })
  }
})

it('cannot be written by `repo.update`, which agents may call', () => {
  const parsed = RepoUpdate.parse({
    repo: 'id:repo',
    updates: { displayName: 'app', cloudCopyConsent: { key: 'allowed' } }
  })
  expect(parsed.updates).not.toHaveProperty('cloudCopyConsent')
})
