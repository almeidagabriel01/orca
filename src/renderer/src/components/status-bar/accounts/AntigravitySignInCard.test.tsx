// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

const h = vi.hoisted((): { view: Record<string, unknown>; start: ReturnType<typeof vi.fn> } => ({
  view: { status: 'known', flow: null, auth: 'signedOut', error: null },
  start: vi.fn()
}))

vi.mock('../../provider-accounts/use-antigravity-chat-sign-in', () => ({
  useAntigravityChatSignIn: () => h.view,
  useAntigravityChatSignInControls: () => ({
    alert: null,
    signInDisabled: false,
    start: h.start,
    flow: h.view.flow,
    line: 'Waiting',
    url: null,
    pending: false,
    cancel: vi.fn()
  })
}))
vi.mock('../../provider-accounts/AntigravityChatSignInFlowPanel', () => ({
  AntigravityChatSignInFlowPanel: () => <div>flow panel</div>
}))

import { AntigravitySignInCard } from './AntigravitySignInCard'

const owner: RuntimeClientTarget = {
  kind: 'environment',
  environmentId: 'vps'
}
const show = (): void => {
  render(<AntigravitySignInCard owner={owner} hostLabel="VPS" />)
}
afterEach(() => {
  cleanup()
  h.start.mockClear()
})

it('offers a one-time sign-in when the host has no agy login', () => {
  h.view = { status: 'known', flow: null, auth: 'signedOut', error: null }
  show()
  expect(screen.getByText('Antigravity needs sign-in on VPS')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Sign in with Google' }))
  expect(h.start).toHaveBeenCalledOnce()
})

it('shows the flow panel while signing in', () => {
  h.view = {
    status: 'known',
    flow: { phase: 'waiting', flowId: 'f' },
    auth: 'signedOut',
    error: null
  }
  show()
  expect(screen.getByText('flow panel')).toBeTruthy()
})

it('disappears once signed in or while the host has not answered', () => {
  for (const view of [
    { status: 'known', flow: null, auth: 'signedIn', error: null },
    { status: 'unknown', flow: null, auth: 'unknown', error: null }
  ]) {
    h.view = view
    const { container } = render(<AntigravitySignInCard owner={owner} hostLabel="VPS" />)
    expect(container.firstChild).toBeNull()
    cleanup()
  }
})
