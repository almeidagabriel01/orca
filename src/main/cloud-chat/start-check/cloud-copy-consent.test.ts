import { describe, expect, it, vi } from 'vitest'
import { RepoUpdate } from '#shared/rpc-contract/projects/repo-params'
import { saveCloudCopyConsent } from './cloud-copy-consent'

describe('the owner’s copy answer', () => {
  it('is saved per account, beside the other accounts’ answers', async () => {
    const updateRepo = vi.fn()
    const runtime = {
      showRepo: async () => ({ cloudCopyConsent: { other: 'allowed' } }),
      updateRepo
    }
    await saveCloudCopyConsent(runtime as unknown as Parameters<typeof saveCloudCopyConsent>[0], {
      repo: 'id:repo',
      accountKey: 'key',
      value: 'denied'
    })
    expect(updateRepo).toHaveBeenCalledWith('id:repo', {
      cloudCopyConsent: { other: 'allowed', key: 'denied' }
    })
  })

  it('cannot be written by `repo.update`, which agents may call', () => {
    const parsed = RepoUpdate.parse({
      repo: 'id:repo',
      updates: { displayName: 'app', cloudCopyConsent: { key: 'allowed' } }
    })
    expect(parsed.updates).not.toHaveProperty('cloudCopyConsent')
  })
})
