// What a cloud chat adds to the chat screen: the bar over the composer, and under the transcript the
// notice about a session Orca can't follow, or the result being brought back.
import { useRef, useState, type ReactElement } from 'react'
import { AlertCircle } from 'lucide-react-native'
import { isCloudChatAgent } from '../../../src/shared/agent-launch/cloud/cloud-chat-agent'
import type { CloudBringBackResult } from '../../../src/shared/agent-launch/cloud/cloud-run-contract'
import { modelChoicesOf, useHostTargetModelChoices } from '../bots/settings/use-bot-model-choices'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { openExternalLink } from '../platform/external-links/external-link'
import { MobileNativeChatCard } from '../session/native-chat/transcript/kit/MobileNativeChatCard'
import type { MobileNativeChatCardAction } from '../session/native-chat/transcript/kit/MobileNativeChatCardButton'
import { CHAT_CARD_ICON } from '../session/native-chat/transcript/kit/mobile-native-chat-card-layout'
import { useNow } from '../hooks/use-now'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { MobileCloudChatBar } from './MobileCloudChatBar'
import { cloudChatStateLabel, cloudRefusalText } from './mobile-cloud-chat-copy'
import { bringMobileCloudResult } from './mobile-cloud-run-requests'
import { useMobileSessionSummary } from './use-mobile-cloud-status'

const SESSIONS_PAGE = 'https://claude.ai/code'

export type MobileCloudChat = {
  bar: ReactElement | null
  notice: ReactElement | null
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
  send
}: {
  client: RpcClient | null
  sessionId: string | null
  agent: string
  computer: string
  workspace: string
  send: (text: string) => void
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
  const [brought, setBrought] = useState<({ sessionId: string } & Brought) | null>(null)
  const [waitedFor, setWaitedFor] = useState<number | null>(null)
  // A second tap while applying would answer "workspace changed" over the first one's success.
  const inFlight = useRef(false)
  const [applying, setApplying] = useState(false)
  if (!inCloud) {
    return undefined
  }

  const open = () => void openExternalLink(cloud?.url ?? SESSIONS_PAGE)
  const lost = cloud?.sessionMissing === true || cloud?.readState === 'unreadable'
  const held = brought?.sessionId === sessionId ? brought : null

  async function bring(apply?: string): Promise<void> {
    if (!client || !sessionId || inFlight.current) {
      return
    }
    inFlight.current = true
    setApplying(apply !== undefined)
    // Kept while applying, so the card doesn't vanish under the finger.
    if (!apply) {
      setBrought({ sessionId, kind: 'busy' })
    }
    try {
      const result = await bringMobileCloudResult(client, sessionId, apply)
      setBrought({ sessionId, kind: 'result', result })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setBrought({ sessionId, kind: 'error', message })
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
              }
            ],
            onClose: close
          })
    }
  } else if (cloud?.sessionMissing) {
    notice = card({
      title: t('cloudRun.chat.notFound', 'Session not found'),
      text: t(
        'cloudRun.chat.notFoundBody',
        'Claude answered that this session does not exist. Orca can’t tell if it is really gone. What Orca already read stays here.'
      ),
      red: true,
      actions: [{ label: 'claude.ai/code', onPress: open }]
    })
  } else if (cloud?.readState === 'unreadable') {
    const unknown = t(
      'cloudRun.chat.unreadableBody',
      'Orca doesn’t know if Claude is working, waiting or done.'
    )
    const lastRead =
      cloud.readAt === undefined
        ? null
        : t('cloudRun.chat.lastRead', 'Minutes since the last read: {{count}}.', {
            count: Math.max(0, Math.floor((now - cloud.readAt) / 60_000))
          })
    notice = card({
      title: t('cloudRun.chat.unreadable', 'Can’t read this session'),
      text: [unknown, lastRead].filter(Boolean).join(' '),
      actions: [{ label: 'claude.ai/code', onPress: open }]
    })
  } else if (cloud?.quietSince !== undefined && waitedFor !== cloud.quietSince) {
    const since = cloud.quietSince
    notice = card({
      title: t('cloudRun.chat.quiet', 'No news for {{count}} minutes', {
        count: Math.max(0, Math.floor((now - since) / 60_000))
      }),
      text: t(
        'cloudRun.chat.quietBody',
        'Claude has not said it finished, and nothing changed. A long command may be running, or the session may have stopped. Asking for an update interrupts a running command.'
      ),
      actions: [
        {
          label: t('cloudRun.chat.keepWaiting', 'Keep waiting'),
          onPress: () => setWaitedFor(since)
        },
        {
          label: t('cloudRun.chat.askUpdate', 'Ask for an update'),
          // Once: each message interrupts what is running.
          onPress: () => {
            setWaitedFor(since)
            send(t('cloudRun.chat.updateRequest', 'Give me a short update on where you are.'))
          }
        }
      ]
    })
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
          bringDisabled={summary.status === 'working' || held?.kind === 'busy'}
        />
      ) : null,
    notice,
    sendDisabled: cloud?.sessionMissing === true
  }
}
