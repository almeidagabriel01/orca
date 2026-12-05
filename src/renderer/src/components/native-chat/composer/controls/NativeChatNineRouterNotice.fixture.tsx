import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { NativeChatNineRouterNoticeView } from './NativeChatNineRouterNotice'

export const composerNineRouter = defineFixture({
  width: 420,
  render: () => (
    <div className="flex items-center gap-2 rounded-md border p-2">
      <NativeChatNineRouterNoticeView reachable />
    </div>
  )
})

export const composerNineRouterUnreachable = defineFixture({
  width: 420,
  render: () => (
    <div className="flex items-center gap-2 rounded-md border p-2">
      <NativeChatNineRouterNoticeView reachable={false} />
    </div>
  )
})
