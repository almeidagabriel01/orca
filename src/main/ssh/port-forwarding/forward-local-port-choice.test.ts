import { describe, expect, it } from 'vitest'
import { addForwardOnFreeLocalPort } from './forward-local-port-choice'

describe('addForwardOnFreeLocalPort', () => {
  // Maestro's dadb scans 127.0.0.1:5555-5683 for an adb device and hangs on anything else answering.
  it('never picks the adb server port or the emulator range', async () => {
    const picked: number[] = []
    for (const remotePort of [5037, 5560]) {
      const entry = await addForwardOnFreeLocalPort({
        remotePort,
        add: async (localPort) => ({
          id: `pf-${localPort}`,
          connectionId: 'target',
          localPort,
          remoteHost: 'localhost',
          remotePort
        }),
        remove: async () => undefined,
        holdsIpv6Loopback: true
      })
      picked.push(entry.localPort)
    }
    expect(picked[0]).not.toBe(5037)
    expect(picked[1]).toBeGreaterThan(5683)
  })
})
