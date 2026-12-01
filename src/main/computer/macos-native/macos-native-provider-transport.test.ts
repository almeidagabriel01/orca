import { describe, expect, it } from 'vitest'
import { macOSProviderAgentArgs } from './macos-native-provider-transport'

describe('macOSProviderAgentArgs', () => {
  // Packaged agents attributed to Orca.app used its (possibly stale) grant while the probe checked the helper's.
  it('always asks the agent to be judged by TCC as the helper, like the permission probe', () => {
    expect(macOSProviderAgentArgs('/tmp/p.sock', '/tmp/p.token')).toEqual([
      '--agent',
      '/tmp/p.sock',
      '--token-file',
      '/tmp/p.token',
      '--self-responsible'
    ])
  })
})
