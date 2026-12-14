import { describe, expect, it } from 'vitest'
import { createMacProbe, parseMacProbe } from './mac-probe'

const found = (cwd: string) => JSON.stringify({ peer: 'mac', clone: cwd, cwd })

describe('mac probe', () => {
  it('returns the Mac cwd only inside the clone, for the same peer', () => {
    expect(parseMacProbe(0, found('/r'), 'mac')).toBe('/r')
    const moved = JSON.stringify({
      peer: 'mac',
      clone: '/Users/g/DEV/r',
      cwd: '/Users/g/DEV/r/sub'
    })
    expect(parseMacProbe(0, moved, 'mac')).toBe('/Users/g/DEV/r/sub')
    expect(parseMacProbe(3, '', 'mac')).toBe(false)
    // Clone de trabalho em outro commit ou com alterações: o comando não roda nele.
    expect(parseMacProbe(4, '', 'mac')).toBe(false)
    expect(parseMacProbe(0, found('/r'), 'outro')).toBe(false)
    const bad = (clone: string, cwd: string) =>
      parseMacProbe(0, JSON.stringify({ peer: 'mac', clone, cwd }), 'mac')
    expect(bad('/m/r', '/m/other')).toBeNull()
    expect(bad('/m/r', '/m/rx')).toBeNull()
    expect(bad('/m/r', '/m/r/../x')).toBeNull()
    expect(bad('/m/r', 'm/r/sub')).toBeNull()
    expect(bad('m/r', 'm/r')).toBeNull()
    expect(bad('/m/r', '/m/r/')).toBeNull()
    expect(parseMacProbe(0, '{"cwd":"/r"}', 'mac')).toBeNull()
    expect(parseMacProbe(2, '', 'mac')).toBeNull()
    expect(parseMacProbe(null, '', 'mac')).toBeNull()
    expect(parseMacProbe(0, 'nao json', 'mac')).toBeNull()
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
    expect(await probe('/r', 'mac')).toBe('/r')
    expect(await probe('/r', 'mac')).toBe('/r')
    expect(calls).toBe(1)
    clock = 600_000
    result = { code: 3, stdout: '' }
    expect(await probe('/r', 'mac')).toBeNull()
    expect(calls).toBe(2)
    clock = 1_200_000
    result = { code: 2, stdout: '' }
    expect(await probe('/r', 'mac')).toBeNull()
    expect(await probe('/r', 'mac')).toBeNull()
    expect(calls).toBe(4)
  })
})
