// The strip above a cloud chat's composer: where the task runs, its page, and bringing its result back.

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Cloud, Download, ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { agentStateLabel } from '@/lib/agent-status/presentation/agent-state-label'
import { useNativeChatTabOwnerWorktreeId } from '@/lib/agent-session/tab-identity/use-native-chat-tab-owner'
import { openHttpLink } from '@/lib/browser/navigation/http-link-routing'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { getStructuredAgentSessionStatusFeed } from '@/runtime/native-chat/status/structured-agent-session-status-feed'
import { getRuntimeGitCommitCompare } from '@/runtime/source-control/git/runtime-git-diff-client'
import { appStoreActions } from '@/store/actions'
import { useAppStore } from '@/store'
import { useWorktreeById } from '@/store/workspaces/selection/use-selected-worktree'
import { structuredAgentSessionTargetPlace } from '../../pane/ownership/use-structured-agent-session-host-label'
import { sayNativeChatSessionOptionTranslated } from '../../session/options/controls/native-chat-session-option-labels-text'
import { cloudChatProvider } from '../../../../../../shared/agent-launch/cloud/cloud-chat-agent'
import {
  cloudResultCanCome,
  type CloudBringBackResult,
  type CloudReadState
} from '../../../../../../shared/agent-launch/cloud/cloud-run-contract'
import type { AgentSessionStatusSummary } from '../../../../../../shared/agent-session/agent-session-wire'
import { AGENT_SESSION_CLOUD_RUNS_RUNTIME_CAPABILITY } from '../../../../../../shared/agent-session/capabilities/agent-session-runtime-capabilities'
import { savedModelLabel } from '../../../../../../shared/agent-session/options/model-catalog/model-id-label'
import { nativeChatSessionChoiceLabel } from '../../../../../../shared/native-chat/input/session-options/native-chat-session-option-labels'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { NativeChatCloudResultCard } from './NativeChatCloudResultCard'

/** View diff leaves this tab, and the result must still be here to apply on the way back. */
const resultsBeingViewed = new Map<string, { result: CloudBringBackResult; turn: string }>()

/** Tells one turn's answer from the next, also when the next one ran while the chat was closed. */
const turnOf = (summary: AgentSessionStatusSummary | undefined): string =>
  JSON.stringify([summary?.latestPrompt, summary?.lastAssistantMessage])

export function NativeChatCloudRunDock({
  target,
  sessionId,
  tabId
}: {
  target: RuntimeClientTarget
  sessionId: string
  tabId: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const worktreeId = useNativeChatTabOwnerWorktreeId(tabId)
  const supported =
    useStructuredAgentSessionHostCapabilityState(
      target,
      AGENT_SESSION_CLOUD_RUNS_RUNTIME_CAPABILITY
    ) === 'supported'
  const feed = useMemo(() => getStructuredAgentSessionStatusFeed(target), [target])
  useEffect(() => (supported ? feed.activate() : undefined), [supported, feed])
  const subscribe = useCallback(
    (listener: () => void) => feed.subscribeSession(sessionId, listener),
    [feed, sessionId]
  )
  const summary = useSyncExternalStore(subscribe, () => feed.getSnapshot().get(sessionId))
  const worktree = useWorktreeById(worktreeId)
  const computer = useAppStore((state) => structuredAgentSessionTargetPlace(state, target, t))
  const [brought, setBrought] = useState(() => resultsBeingViewed.get(sessionId) ?? null)
  const [busy, setBusy] = useState(false)
  const cloud = summary?.cloud
  // A new turn outdates what was shown: its counts, its diff and its button go.
  if (brought && cloud && (cloud.readState === 'working' || brought.turn !== turnOf(summary))) {
    resultsBeingViewed.delete(sessionId)
    setBrought(null)
  }
  if (!supported || !cloud) {
    return null
  }
  const { readState, url } = cloud
  const failed = t('cloudRunResult.failed', 'Couldn’t bring the result.')
  // The host's own words say what state the workspace is in.
  const reportFailure = (what: string, error: unknown): void => {
    console.warn(`[cloud-chat] ${what}`, error)
    toast.error(failed, { description: error instanceof Error ? error.message : undefined })
  }

  const bringBack = async (apply?: string): Promise<void> => {
    setBusy(true)
    resultsBeingViewed.delete(sessionId)
    try {
      const result = await callStructuredAgentSession<CloudBringBackResult>(
        target,
        'agentSession.bringBack',
        { sessionId, ...(apply ? { apply } : {}) }
      )
      setBrought({ result, turn: turnOf(feed.getSnapshot().get(sessionId)) })
    } catch (error) {
      reportFailure('could not bring a result back', error)
    } finally {
      setBusy(false)
    }
  }

  const viewDiff = async (preview: string): Promise<void> => {
    if (!worktreeId || !worktree) {
      return
    }
    try {
      const compare = await getRuntimeGitCommitCompare(
        { target, worktreeId, worktreePath: worktree.path },
        preview
      )
      if (brought) {
        resultsBeingViewed.set(sessionId, brought)
      }
      appStoreActions.openCommitAllDiffs(
        worktreeId,
        worktree.path,
        compare.summary,
        compare.entries
      )
    } catch (error) {
      reportFailure('could not open a cloud result’s diff', error)
    }
  }

  const stateLabel = (state: CloudReadState): string =>
    state === 'unreadable' ? t('cloudRunResult.cantRead', 'Can’t read') : agentStateLabel(state, t)
  const facts = [
    summary.model ? savedModelLabel('claude', summary.model) : null,
    summary.effort
      ? nativeChatSessionChoiceLabel(
          { value: summary.effort, label: summary.effort },
          sayNativeChatSessionOptionTranslated,
          'effort'
        )
      : null,
    readState ? stateLabel(readState) : null
  ]
  const openSession = url ? () => void openHttpLink(url, { forceSystemBrowser: true }) : undefined

  return (
    <div className="native-chat-composer-gutter pt-2">
      <div className="mx-auto flex w-full max-w-(--chat-content-max-width) flex-col gap-3">
        {brought ? (
          <NativeChatCloudResultCard
            result={brought.result}
            computer={computer}
            workspace={worktree?.displayName ?? ''}
            busy={busy}
            onApply={(shown) => void bringBack(shown)}
            onViewDiff={(preview) => void viewDiff(preview)}
            {...(openSession ? { onOpenSession: openSession } : {})}
          />
        ) : null}
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs">
          <Cloud aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="font-medium" title={cloud.account?.label}>
            {cloudChatProvider('claude-cloud').label}
          </span>
          <span className="text-muted-foreground">{facts.filter(Boolean).join(' · ')}</span>
          <span className="ml-auto flex items-center gap-1">
            {openSession ? (
              <Button variant="ghost" size="xs" onClick={openSession}>
                <ExternalLink aria-hidden />
                {t('cloudRunResult.openSession', 'Open on claude.ai/code')}
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="xs"
              disabled={busy || !cloudResultCanCome(summary)}
              onClick={() => void bringBack()}
            >
              <Download aria-hidden />
              {t('cloudRunResult.bring', 'Bring result')}
            </Button>
          </span>
        </div>
      </div>
    </div>
  )
}
