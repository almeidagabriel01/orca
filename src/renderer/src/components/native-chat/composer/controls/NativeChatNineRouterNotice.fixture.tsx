import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { NativeChatNineRouterUnreachable } from './NativeChatNineRouterNotice'

export const composerNineRouterUnreachable = defineFixture({
  width: 420,
  render: () => (
    <div className="flex items-center gap-2 rounded-md border p-2">
      <NativeChatNineRouterUnreachable />
    </div>
  )
})
