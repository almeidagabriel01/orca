import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import { RecoverableRenderErrorBoundary } from '@/components/error-boundaries/RecoverableRenderErrorBoundary'
import { structuredAgentSessionDraftScopeKey } from '@/store/native-chat/drafts/native-chat-draft-scope'
import { NativeChatComposer } from '../../composer/NativeChatComposer'
import { FloatingChatSourceContext } from '../../composer/controls/FloatingChatHostPicker'
import { isFloatingWorkspaceId } from '../../../../../../shared/workspace/identity/floating-workspace-worktree'
import { NativeChatCloudRunDock } from '../../messages/notices/NativeChatCloudRunDock'
import type { NativeChatComposerHandle } from '@/store/native-chat/mounted-composers/native-chat-composer-handle'
import { NativeChatInstallSlot } from '../../host-access/NativeChatInstallSlot'
import type { NativeChatStructuredViewProps } from '../../native-chat-view-types'
import { useUsageLimitHoldsQueue } from '../../queue/use-usage-limit-holds-queue'
import { NativeChatDockStandaloneJoinedCardSlot } from './native-chat-dock-joined-card'
import { NativeChatComposerSlot } from '../actions/NativeChatContinuedOnBanner'
import type { NativeChatHandOffTarget } from '../actions/use-native-chat-hand-off'

type ComposerProps = Parameters<typeof NativeChatComposer>[0]

/** Bottom of a structured chat's dock: standalone joined card (when no joinable surface is shown),
 *  agent install slot, and the chat composer. */
export function NativeChatStructuredDockFooter({
  pane,
  paneKey,
  composerRef,
  composerShown,
  install,
  setupFailedInCard,
  composerStopControls,
  steerHead,
  editNewestQueued,
  transport,
  notices,
  messages,
  handOff,
  preWork
}: {
  pane: Omit<NativeChatStructuredViewProps, 'mode'>
  paneKey: string
  composerRef: RefObject<NativeChatComposerHandle | null>
  composerShown: boolean
  install: Parameters<typeof NativeChatInstallSlot>[0]['install'] & {
    unavailableHint?: string
  }
  setupFailedInCard: boolean
  composerStopControls: Partial<ComposerProps>
  steerHead: ComposerProps['steerHead']
  editNewestQueued: ComposerProps['editNewestQueued']
  transport: ComposerProps['structuredTransport']
  notices: ComposerProps['notices']
  messages: NonNullable<ComposerProps['recallSource']>['messages']
  handOff: NativeChatHandOffTarget | null
  /** The chat exists and nothing was said in it yet. */
  preWork: boolean
}): React.JSX.Element {
  const limitHeld = useUsageLimitHoldsQueue()
  const floating = isFloatingWorkspaceId(transport?.worktreeId ?? '')
  const { tabId, groupId, sessionId, agent } = pane
  const preWorkRef = useRef(preWork)
  useLayoutEffect(() => {
    preWorkRef.current = preWork
  }, [preWork])
  const floatingChat = useMemo(
    () =>
      floating && groupId
        ? {
            tabId,
            groupId,
            sessionId,
            agent,
            empty: preWork,
            isEmpty: () => preWorkRef.current
          }
        : null,
    [floating, tabId, groupId, sessionId, agent, preWork]
  )
  return (
    <>
      <NativeChatDockStandaloneJoinedCardSlot />
      {composerShown && (
        <RecoverableRenderErrorBoundary
          boundaryId="native-chat.install-slot"
          surface="terminal-workbench"
          compact
          resetKey={pane.sessionId}
        >
          <NativeChatInstallSlot install={install} inCard={setupFailedInCard} />
        </RecoverableRenderErrorBoundary>
      )}
      {pane.agent === 'claude-cloud' && (
        <NativeChatCloudRunDock
          key={pane.sessionId}
          target={pane.target}
          sessionId={pane.sessionId}
          tabId={pane.tabId}
        />
      )}
      {composerShown ? (
        <NativeChatComposerSlot footer={handOff} pane={pane}>
          <FloatingChatSourceContext.Provider value={floatingChat}>
            <NativeChatComposer
              ref={composerRef}
              terminalTabId={pane.tabId}
              paneKey={paneKey}
              draftScopeKey={structuredAgentSessionDraftScopeKey(pane.sessionId)}
              targetPtyId={null}
              agent={pane.agent}
              {...composerStopControls}
              unavailableHint={install.unavailableHint}
              steerHead={limitHeld ? undefined : steerHead}
              editNewestQueued={editNewestQueued}
              structuredTransport={transport}
              notices={notices}
              recallSource={{ messages, withoutImageMarkers: true }}
            />
          </FloatingChatSourceContext.Provider>
        </NativeChatComposerSlot>
      ) : null}
    </>
  )
}
