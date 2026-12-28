import { Fragment, type ReactElement } from 'react'
import { View } from 'react-native'
import { spacing } from '../../../../theme/mobile-theme'
import type { NativeChatMessage } from '../../../../../../src/shared/native-chat/native-chat-types'
import { tuiAgentDisplayName } from '../../../../../../src/shared/agent-launch/catalog/tui-agent-display-names'
import type { MobileNativeChatLiveLine as LiveLine } from '../turn-state/use-mobile-native-chat-turn-disclosure'
import { MobileNativeChatAwaitingInputRow } from '../messages/MobileNativeChatAwaitingInputRow'
import { MobileNativeChatLiveLine } from '../messages/MobileNativeChatLiveLine'

type MobileNativeChatListRow = { item: NativeChatMessage; index: number }

export function mobileNativeChatListFooter(args: {
  /** Marks the end of the last row; in the footer, so a held list keeps the read it draws. */
  readMark: ReactElement | null
  awaitingInput: 'shown' | 'unshown' | null
  liveLine: LiveLine | null
  /** The gap under the last row the list draws. */
  gapAbove: number
  agent: string | null | undefined
  onToggleReasoning: (key: string) => void
  fontScale: number
  waitingRows: readonly MobileNativeChatListRow[]
  renderRow: (row: MobileNativeChatListRow) => ReactElement
  /** Under the last row: what a cloud chat says about its session. */
  notice?: ReactElement | null
}): ReactElement | null {
  const liveStatus =
    args.awaitingInput === 'unshown' ? (
      <View style={args.gapAbove > 0 ? { paddingTop: args.gapAbove } : undefined}>
        <MobileNativeChatAwaitingInputRow subject={null} pending fontScale={args.fontScale} />
      </View>
    ) : args.liveLine ? (
      <MobileNativeChatLiveLine
        line={args.liveLine}
        waitingOn={args.agent ? (tuiAgentDisplayName(args.agent) ?? args.agent) : null}
        onToggleReasoning={args.onToggleReasoning}
        fontScale={args.fontScale}
        gapAbove={args.gapAbove}
      />
    ) : null
  if (!liveStatus && args.waitingRows.length === 0 && !args.notice) {
    return args.readMark
  }
  return (
    <>
      {args.readMark}
      {liveStatus}
      {args.waitingRows.map((row) => (
        <Fragment key={row.item.id}>{args.renderRow(row)}</Fragment>
      ))}
      {args.notice ? (
        <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.md }}>{args.notice}</View>
      ) : null}
    </>
  )
}
