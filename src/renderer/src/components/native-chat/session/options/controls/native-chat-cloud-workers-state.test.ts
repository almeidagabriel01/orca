import { describe, expect, it } from 'vitest'
import { nativeChatCloudWorkersOn } from './native-chat-cloud-workers-state'

describe('nativeChatCloudWorkersOn', () => {
  it("follows the chat's choice over the host's setting", () => {
    expect(nativeChatCloudWorkersOn(true, 'on', false)).toBe(true)
    expect(nativeChatCloudWorkersOn(true, 'off', true)).toBe(false)
  })

  it("follows the host's setting when the chat has no choice", () => {
    expect(nativeChatCloudWorkersOn(true, undefined, true)).toBe(true)
    expect(nativeChatCloudWorkersOn(true, undefined, false)).toBe(false)
    expect(nativeChatCloudWorkersOn(true, undefined, undefined)).toBe(undefined)
  })

  it('is unknown on a host without cloud workers, whatever was chosen', () => {
    expect(nativeChatCloudWorkersOn(false, 'on', true)).toBe(undefined)
  })
})
