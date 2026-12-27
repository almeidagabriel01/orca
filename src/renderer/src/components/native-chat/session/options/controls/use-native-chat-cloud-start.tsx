import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { getExecutionHostLabel } from '../../../../../../../shared/execution-host/execution-host'
import { CloudCopyQuestionDialog } from '@/components/new-workspace/cloud-run/CloudCopyQuestionDialog'
import { CloudStartNotice } from '@/components/new-workspace/cloud-run/CloudStartNotice'
import { cloudStartBlocks } from '@/components/new-workspace/cloud-run/cloud-start-reading'
import { useCloudCopyQuestion } from '@/components/new-workspace/cloud-run/use-cloud-copy-question'
import { openManageProjectsSettings } from '@/components/new-workspace/type-ahead/manage-settings-navigation'
import { requestCloudStartCheck } from '@/runtime/native-chat/requests/cloud-run-requests'
import { useSessionFeed } from '../../status/structured-agent-session-status-hooks'
import type { CloudStartProblem } from '../../../../../../../shared/agent-launch/cloud/cloud-run-contract'
import type { RuntimeClientTarget } from '../../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { errorMessage } from '../../../../../../../shared/errors/error-message'

/** What a person must see before this chat starts a cloud session: asked when they move it there,
 *  and after a send that started no session because their copy answer is missing. */
export function useNativeChatCloudStart({
  target: passedTarget,
  sessionId,
  worktreeId,
  inCloud
}: {
  target: RuntimeClientTarget
  sessionId: string | undefined
  worktreeId: string | undefined
  inCloud: boolean
}): {
  /** True once the person may go on to the cloud; false leaves the chat where it is. */
  confirmMove: () => Promise<boolean>
  dialogs: React.ReactNode
} {
  const t = useTranslate()
  const question = useCloudCopyQuestion()
  // A new object for the same host would ask the host again on every render.
  const environmentId = passedTarget.kind === 'environment' ? passedTarget.environmentId : null
  const target = useMemo<RuntimeClientTarget>(
    () => (environmentId === null ? { kind: 'local' } : { kind: 'environment', environmentId }),
    [environmentId]
  )
  const repoId = useAppStore((state) =>
    worktreeId ? state.getKnownWorktreeById(worktreeId)?.repoId : undefined
  )
  const repo = useAppStoreKey('repos').find((known) => known.id === repoId)
  const project = repo?.displayName ?? ''
  const consents = useRef(repo?.cloudCopyConsent)
  useEffect(() => {
    consents.current = repo?.cloudCopyConsent
  })
  const hostId = useAppStore((state) =>
    worktreeId ? state.getKnownWorktreeById(worktreeId)?.hostId : undefined
  )
  const computer = hostId
    ? getExecutionHostLabel(hostId)
    : t('cloudRunStart.thisComputer', 'This computer')
  const [shown, setShown] = useState<{
    problem: CloudStartProblem
    decide: (choice: 'go' | 'stop' | 'again') => void
  } | null>(null)

  // `ask` is stable, so the effect below runs for the chat's own changes only.
  const { ask } = question
  const confirmMove = useCallback(async (): Promise<boolean> => {
    if (!repoId || !worktreeId) {
      return true
    }
    const subject = { target, repo: `id:${repoId}`, worktree: `id:${worktreeId}` }
    let acceptUnpushed = false
    try {
      for (;;) {
        const result = await requestCloudStartCheck(target, {
          repo: subject.repo,
          worktree: subject.worktree,
          ...(acceptUnpushed ? { acceptUnpushed: true as const } : {})
        })
        if (result.ok) {
          return true
        }
        if (result.problem.code === 'cloud_copy_needs_owner') {
          if (!(await ask(subject, result.problem))) {
            return false
          }
          continue
        }
        const { problem } = result
        const choice = await new Promise<'go' | 'stop' | 'again'>((decide) =>
          setShown({ problem, decide })
        )
        setShown(null)
        if (choice === 'stop') {
          return false
        }
        acceptUnpushed = choice === 'go'
      }
    } catch (error) {
      toast.error(errorMessage(error))
      return false
    }
  }, [ask, repoId, target, worktreeId])

  const { feed, subscribe } = useSessionFeed(sessionId ?? '', target)
  const latestPrompt = useSyncExternalStore(subscribe, () =>
    sessionId ? feed.getSnapshot().get(sessionId)?.latestPrompt : undefined
  )
  // Only a turn that is over tells that Claude Code, not the host, found out it needs a copy.
  const status = useSyncExternalStore(subscribe, () =>
    sessionId ? feed.getSnapshot().get(sessionId)?.status : undefined
  )
  const hasSession = useSyncExternalStore(subscribe, () => {
    const cloud = sessionId ? feed.getSnapshot().get(sessionId)?.cloud : undefined
    return Boolean(cloud?.url && !cloud.sessionMissing)
  })
  const asking = useRef(false)
  const settledAt = useRef<string | null>(null)
  useEffect(() => {
    if (
      !inCloud ||
      hasSession ||
      status === 'working' ||
      !repoId ||
      !worktreeId ||
      asking.current
    ) {
      return
    }
    const at = JSON.stringify([status, latestPrompt])
    const opened = settledAt.current === null
    if (status === undefined || at === settledAt.current) {
      return
    }
    settledAt.current = at
    // The host refuses the message itself; this puts Orca's own question where the person is.
    const subject = { target, repo: `id:${repoId}`, worktree: `id:${worktreeId}` }
    asking.current = true
    void requestCloudStartCheck(target, {
      repo: subject.repo,
      worktree: subject.worktree,
      acceptUnpushed: true
    })
      .then(async (result) => {
        if (result.ok || result.problem.code !== 'cloud_copy_needs_owner') {
          return
        }
        // Opening a chat doesn't ask again what they already said no to; a new message does.
        if (!opened || consents.current?.[result.problem.accountKey] !== 'denied') {
          await ask(subject, result.problem)
        }
      })
      // A check that can't run says nothing here: the send says why.
      .catch(() => undefined)
      .finally(() => {
        asking.current = false
      })
  }, [ask, hasSession, inCloud, latestPrompt, repoId, status, target, worktreeId])

  const dialogs = (
    <>
      <CloudCopyQuestionDialog
        open={question.open}
        project={project}
        computer={computer}
        onAnswer={question.answer}
        onDismiss={() => question.answer(null)}
      />
      {shown ? (
        <Dialog open onOpenChange={(next) => (next ? undefined : shown.decide('stop'))}>
          <DialogContent className="sm:max-w-md" showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>Claude Cloud</DialogTitle>
            </DialogHeader>
            <CloudStartNotice
              problem={shown.problem}
              computer={computer}
              onCheckAgain={() => shown.decide('again')}
              onProjectSettings={() => {
                shown.decide('stop')
                openManageProjectsSettings(repoId)
              }}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => shown.decide('stop')}>
                {t('cloudRunStart.cancel', 'Cancel')}
              </Button>
              {cloudStartBlocks(shown.problem) ? null : (
                <Button type="button" onClick={() => shown.decide('go')}>
                  {t('cloudRunStart.continue', 'Continue')}
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  )
  return { confirmMove, dialogs }
}
