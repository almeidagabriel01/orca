import { describe, expect, it } from 'vitest'
import { createMacProbe, parseMacProbe } from './mac-probe'

const found = (cwd: string) => JSON.stringify({ peer: 'mac', clone: cwd, cwd })

describe('mac probe', () => {
  it('only accepts a clone whose cwd equals the job cwd', () => {
    expect(parseMacProbe(0, found('/r'), '/r', 'mac')).toBe(true)
    expect(parseMacProbe(0, found('/m/r'), '/r', 'mac')).toBe(false)
    expect(parseMacProbe(3, '', '/r', 'mac')).toBe(false)
    expect(parseMacProbe(0, found('/r'), '/r', 'outro')).toBe(false)
    expect(parseMacProbe(0, '{"cwd":"/r"}', '/r', 'mac')).toBeNull()
    expect(parseMacProbe(2, '', '/r', 'mac')).toBeNull()
    expect(parseMacProbe(null, '', '/r', 'mac')).toBeNull()
    expect(parseMacProbe(0, 'nao json', '/r', 'mac')).toBeNull()
  })

  it('caches by cwd for the ttl and does not cache errors', async () => {
    let calls = 0
    let clock = 0
    let result: { code: number | null; stdout: string } = { code: 0, stdout: found('/r') }
    const probe = createMacProbe(
      async () => {
        calls += 1
        return result
      },
      async () => 600_000,
      () => clock
    )
    expect(await probe('/r', 'mac')).toBe(true)
    expect(await probe('/r', 'mac')).toBe(true)
    expect(calls).toBe(1)
    clock = 600_000
    result = { code: 3, stdout: '' }
    expect(await probe('/r', 'mac')).toBe(false)
    expect(calls).toBe(2)
    clock = 1_200_000
    result = { code: 2, stdout: '' }
    expect(await probe('/r', 'mac')).toBe(false)
    expect(await probe('/r', 'mac')).toBe(false)
    expect(calls).toBe(4)
  })
})
