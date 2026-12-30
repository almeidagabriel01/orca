// What a cloud chat adds to the chat screen: the bar over the composer, and under the transcript the
// notice about a session Orca can't follow, or the result being brought back.
import { useEffect, useRef, useState, type ReactElement } from 'react'
import { View } from 'react-native'
import { AlertCircle } from 'lucide-react-native'
import { isCloudChatAgent } from '../../../src/shared/agent-launch/cloud/cloud-chat-agent'
import {
  CLOUD_NEW_SESSION_PREFIX,
  CLOUD_READ_AGAIN_MESSAGE
} from '../../../src/shared/agent-launch/cloud/cloud-read-actions'
import {
  cloudResultCanCome,
  type CloudBringBackResult
} from '../../../src/shared/agent-launch/cloud/cloud-run-contract'
import type { NativeChatMessage } from '../../../src/shared/native-chat/native-chat-types'
import { openCloudAnswers } from '../../../src/shared/native-chat/transcript/messages/cloud-answers'
import { modelChoicesOf, useHostTargetModelChoices } from '../bots/settings/use-bot-model-choices'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { openExternalLink } from '../platform/external-links/external-link'
import { MobileNativeChatCard } from '../session/native-chat/transcript/kit/MobileNativeChatCard'
import { MobileNativeChatCardButton } from '../session/native-chat/transcript/kit/MobileNativeChatCardButton'
import type { MobileNativeChatCardAction } from '../session/native-chat/transcript/kit/MobileNativeChatCardButton'
import { CHAT_CARD_ICON } from '../session/native-chat/transcript/kit/mobile-native-chat-card-layout'
import { useNow } from '../hooks/use-now'
import { spacing } from '../theme/mobile-theme'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { MobileCloudChatBar } from './MobileCloudChatBar'
import { cloudChatStateLabel, cloudRefusalText } from './mobile-cloud-chat-copy'
import { bringMobileCloudResult } from './mobile-cloud-run-requests'
import { useMobileSessionSummary } from './use-mobile-cloud-status'
import { errorMessage } from '../../../src/shared/errors/error-message'

const SESSIONS_PAGE = 'https://claude.ai/code'

export type MobileCloudChat = {
  bar: ReactElement | null
  notice: ReactElement | null
  /** Someone asked for the result, whose card sits at the chat's end. */
  bringing: boolean
  /** A session that isn't there takes no message. */
  sendDisabled: boolean
}

type Brought =
  | { kind: 'busy' }
  | { kind: 'error'; message: string }
  | { kind: 'result'; result: CloudBringBackResult }

export function useMobileCloudChat({
  client,
  sessionId,
  agent,
  computer,
  workspace,
  send,
  stop,
  viewDiff,
  messages,
  firstAsk,
  onSignIn
}: {
  client: RpcClient | null
  sessionId: string | null
  agent: string
  computer: string
  workspace: string
  send: (text: string) => void
  /** Stops the running turn; absent when none can stop. */
  stop: (() => void) | undefined
  /** Opens the review of one commit of the workspace. */
  viewDiff: (commit: string, workspaceId: string) => void
  messages: readonly NativeChatMessage[]
  /** The task a new session starts on: what the person first asked. */
  firstAsk: string
  /** Opens the accounts of the computer that runs the chat; absent when the phone can't reach them. */
  onSignIn: (() => void) | undefined
}): MobileCloudChat | undefined {
  const inCloud = isCloudChatAgent(agent)
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const summary = useMobileSessionSummary(client, inCloud ? sessionId : null)
  const cloud = summary?.cloud
  const now = useNow(30_000, cloud?.quietSince !== undefined || cloud?.readAt !== undefined)
  const host = useHostTargetModelChoices(client, true, {
    agent: inCloud ? 'claude' : null,
    worktree: undefined,
    scopeKey: 'claude-cloud',
    pickedModel: summary?.model
  })
  const [brought, setBrought] = useState<({ sessionId: string; turn: string } & Brought) | null>(
    null
  )
  const [waitedFor, setWaitedFor] = useState<number | null>(null)
  // A second tap while applying would answer "workspace changed" over the first one's success.
  const inFlight = useRef(false)
  const [applying, setApplying] = useState(false)
  // Sent once the stopped turn is over; sooner, it would wait behind that turn.
  const [updateAskedFor, setUpdateAskedFor] = useState<string | null>(null)
  const updateDue =
    updateAskedFor !== null && updateAskedFor === sessionId && summary?.status !== 'working'
  const updateText = t('cloudRun.chat.updateRequest', 'Give me a short status update.')
  useEffect(() => {
    if (updateDue) {
      setUpdateAskedFor(null)
      send(updateText)
    }
  }, [updateDue, send, updateText])
  const answers = openCloudAnswers(messages, cloud?.readState)
  if (!inCloud) {
    return undefined
  }

  const open = () => void openExternalLink(cloud?.url ?? SESSIONS_PAGE)
  const lost = cloud?.readState === 'unreadable'
  const quietSince = cloud?.readState === 'working' ? cloud.quietSince : undefined
  // A new turn outdates what was brought: its counts, its diff and its button go.
  const turn = JSON.stringify([summary?.latestPrompt, summary?.lastAssistantMessage])
  const held =
    brought?.sessionId === sessionId && brought.turn === turn && cloud?.readState !== 'working'
      ? brought
      : null

  async function bring(apply?: string): Promise<void> {
    if (!client || !sessionId || inFlight.current) {
      return
    }
    inFlight.current = true
    setApplying(apply !== undefined)
    // Kept while applying, so the card doesn't vanish under the finger.
    if (!apply) {
      setBrought({ sessionId, turn, kind: 'busy' })
    }
    try {
      const result = await bringMobileCloudResult(client, sessionId, apply)
      setBrought({ sessionId, turn, kind: 'result', result })
    } catch (error) {
      const message = errorMessage(error)
      setBrought({ sessionId, turn, kind: 'error', message })
    } finally {
      inFlight.current = false
      setApplying(false)
    }
  }

  const card = (props: {
    title: string
    text?: string
    red?: boolean
    actions?: MobileNativeChatCardAction[]
    onClose?: () => void
  }) => (
    <MobileNativeChatCard
      icon={
        <AlertCircle
          size={CHAT_CARD_ICON}
          strokeWidth={2}
          color={props.red ? colors.statusRed : colors.textMuted}
        />
      }
      title={props.title}
      text={props.text}
      later={props.onClose ? { label: props.title, folds: false, onClose: props.onClose } : null}
      actions={props.actions}
      fontScale={1}
    />
  )

  let notice: ReactElement | null = null
  if (held) {
    const close = () => setBrought(null)
    if (held.kind === 'busy') {
      notice = card({ title: t('cloudRun.result.reading', 'Reading the result…') })
    } else if (held.kind === 'error') {
      notice = card({
        title: t('cloudRun.result.failed', 'Couldn’t bring the result'),
        text: held.message,
        red: true,
        onClose: close
      })
    } else if (held.result.kind === 'refused') {
      notice = card({
        title: t('cloudRun.result.failed', 'Couldn’t bring the result'),
        text: cloudRefusalText(t, held.result),
        red: true,
        onClose: close
      })
    } else {
      const { result } = held
      const counts = { files: result.files, added: result.added, removed: result.removed }
      const shown = result.kind === 'patch' ? result.sha256 : result.commit
      notice = result.applied
        ? card({
            title: t('cloudRun.result.applied', 'Changes applied'),
            text: t(
              'cloudRun.result.appliedBody',
              'Files: {{files}}, +{{added}} −{{removed}}, now on {{workspace}}.',
              { ...counts, workspace }
            ),
            onClose: close
          })
        : card({
            title: t('cloudRun.result.ready', 'Result checked, ready to bring to {{computer}}', {
              computer
            }),
            text: t(
              'cloudRun.result.readyBody',
              'Files: {{files}}, +{{added}} −{{removed}}. It applies cleanly to {{workspace}}.',
              { ...counts, workspace }
            ),
            actions: [
              {
                label: t('cloudRun.result.apply', 'Apply changes'),
                pending: applying,
                onPress: () => void bring(shown)
              },
              {
                label: t('cloudRun.result.viewDiff', 'View diff'),
                onPress: () => viewDiff(result.preview, summary?.workspaceId ?? '')
              }
            ],
            onClose: close
          })
    }
  } else if (lost && cloud?.accountProblem) {
    // A guest's status names no account: nothing to show, and nothing they may sign in to.
    const account = cloud.account?.label
    const named = { account: account ?? t('cloudRun.account.unnamed', 'This session’s account') }
    notice = card({
      title:
        cloud.accountProblem === 'cloud_account_changed'
          ? t('cloudRun.account.changedTitle', '{{account}} now has another login', named)
          : t('cloudRun.account.notConnectedTitle', '{{account}} isn’t connected', named),
      text: t(
        'cloudRun.account.openBody',
        'The session is still in the cloud. Orca won’t read or answer it with another account. Sign in to the same account again on the computer that runs this chat.'
      ),
      red: true,
      actions:
        account && onSignIn
          ? [{ label: t('cloudRun.account.signIn', 'Sign in'), onPress: onSignIn }]
          : []
    })
  } else if (lost) {
    const missing = cloud?.sessionMissing === true
    // The computer's own link; an older answer without one offers no button that guesses the page.
    const actions: MobileNativeChatCardAction[] = [
      ...(cloud?.url ? [{ label: 'claude.ai/code', onPress: open }] : []),
      {
        label: t('cloudRun.chat.tryAgain', 'Try again'),
        onPress: () => send(CLOUD_READ_AGAIN_MESSAGE)
      }
    ]
    if (missing) {
      actions.push({
        label: t('cloudRun.chat.newSession', 'Start a new session'),
        disabled: !firstAsk,
        onPress: () => send(`${CLOUD_NEW_SESSION_PREFIX}${firstAsk}`)
      })
    }
    const minutes =
      cloud?.readAt === undefined
        ? null
        : Math.max(1, Math.round((Math.max(now, cloud.readAt) - cloud.readAt) / 60_000))
    notice = missing
      ? card({
          title: t('cloudRun.chat.notFound', 'Session not found'),
          text: t(
            'cloudRun.chat.notFoundBody',
            'Claude answered that this session does not exist. Orca can’t tell if it is really gone. What Orca already read stays here.'
          ),
          red: true,
          actions
        })
      : card({
          title: t('cloudRun.chat.unreadable', 'Can’t read this session'),
          text: [
            t(
              'cloudRun.chat.unreadableBody',
              'Orca doesn’t know if Claude is working, waiting or done.'
            ),
            minutes === null
              ? null
              : minutes === 1
                ? t('cloudRun.chat.lastRead_one', 'The last read was {{count}} minute ago.', {
                    count: minutes
                  })
                : t('cloudRun.chat.lastRead_other', 'The last read was {{count}} minutes ago.', {
                    count: minutes
                  }),
            t('cloudRun.chat.mayStillRun', 'The session may still be running.')
          ]
            .filter(Boolean)
            .join(' '),
          actions
        })
  } else if (quietSince !== undefined && waitedFor !== quietSince) {
    notice = card({
      title: t('cloudRun.chat.quiet', 'No news for 30 minutes'),
      text: t(
        'cloudRun.chat.quietBody',
        'Claude has not said it finished, and nothing changed. A long command may be running, or the session may have stopped. Asking for an update interrupts a running command.'
      ),
      actions: [
        {
          label: t('cloudRun.chat.keepWaiting', 'Keep waiting'),
          onPress: () => setWaitedFor(quietSince)
        },
        {
          label: t('cloudRun.chat.askUpdate', 'Ask for an update'),
          // Once: each message interrupts what is running.
          onPress: () => {
            setWaitedFor(quietSince)
            if (stop) {
              stop()
              setUpdateAskedFor(sessionId)
            } else {
              send(updateText)
            }
          }
        }
      ]
    })
  }

  if (answers && !notice) {
    notice = (
      <View style={{ gap: spacing.sm }}>
        {answers.answers.map((answer) => (
          <MobileNativeChatCardButton
            key={answer}
            action={{ label: answer, onPress: () => send(answer) }}
            shares={false}
          />
        ))}
      </View>
    )
  }

  const choices = modelChoicesOf(host, 'claude', {
    model: summary?.model,
    options: summary?.effort ? { effort: summary.effort } : {}
  })
  const effort = summary?.effort
    ? choices?.effort?.option.kind.choices.find((c) => c.value === summary.effort)?.label
    : undefined
  return {
    // Nothing runs in the cloud before the first message, and a lost session has no state to show.
    bar:
      summary && cloud && !lost ? (
        <MobileCloudChatBar
          detail={[
            summary.model ? (choices?.model?.label ?? summary.model) : null,
            effort,
            cloudChatStateLabel(t, summary, now)
          ]
            .filter(Boolean)
            .join(' · ')}
          onOpen={open}
          onBring={() => void bring()}
          bringDisabled={!cloudResultCanCome(summary) || held?.kind === 'busy'}
        />
      ) : null,
    notice,
    bringing: held?.kind === 'busy',
    sendDisabled: lost && cloud?.sessionMissing === true
  }
}
