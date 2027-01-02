import { defineFixture } from '../../../component-fixtures/component-fixture'
import type { AntigravityChatSignInControls } from '../../provider-accounts/use-antigravity-chat-sign-in'
import { AntigravitySignInCardView } from './AntigravitySignInCard'

const controls = (over: Partial<AntigravityChatSignInControls>): AntigravityChatSignInControls => ({
  flow: null,
  known: true,
  auth: 'signedOut',
  signingIn: false,
  ownFlow: false,
  startedHere: false,
  starting: false,
  browserOpened: false,
  url: null,
  line: null,
  alert: null,
  verification: null,
  requestError: null,
  startForAccount: () => {},
  dismissError: () => {},
  leave: () => {},
  action: 'signIn',
  pending: false,
  copy: { canCopy: true, copyText: async () => true, status: 'idle', feedbackId: undefined },
  copyLabel: 'Copy sign-in link',
  signInDisabled: false,
  recoveryDisabled: false,
  start: () => {},
  addAccount: () => {},
  cancel: () => {},
  send: () => {},
  ...over
})

const frame = (node: React.ReactNode) =>
  defineFixture({
    width: 360,
    render: () => <div className="bg-background py-3">{node}</div>
  })

export const needsSignIn = frame(
  <AntigravitySignInCardView prompt="signedOut" hostLabel="VPS" signIn={controls({})} />
)
export const flowOpen = frame(
  <AntigravitySignInCardView
    prompt="signingIn"
    hostLabel="VPS"
    signIn={controls({
      signingIn: true,
      ownFlow: true,
      url: 'https://accounts.google.com/o/oauth2/auth?x',
      line: 'Finish in your browser, then paste the code.',
      flow: {
        flowId: 'f',
        phase: 'waiting',
        url: 'https://accounts.google.com/o/oauth2/auth?x'
      }
    })}
  />
)
