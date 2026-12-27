import { useCallback, useEffect, useRef, useState } from 'react'
import { requestCloudStartCheck } from '@/runtime/native-chat/requests/cloud-run-requests'
import type { CloudStartCheck } from '../../../../../shared/agent-launch/cloud/cloud-run-contract'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { errorMessage } from '../../../../../shared/errors/error-message'

export type CloudStartSubject = {
  target: RuntimeClientTarget
  repo: string
  worktree?: string
  baseBranch?: string
}

export type CloudStartCheckState = {
  checking: boolean
  result: CloudStartCheck | null
  /** The check itself failed, so nothing is known. */
  error: string | null
  /** Asks again and returns the answer; null when it could not be had. */
  check: (acceptUnpushed?: boolean) => Promise<CloudStartCheck | null>
}

/** What `agentSession.cloudStartCheck` says about `subject`, asked again whenever it changes. */
export function useCloudStartCheck(subject: CloudStartSubject | null): CloudStartCheckState {
  const key = subject ? JSON.stringify(subject) : null
  const [answer, setAnswer] = useState<{
    key: string
    result: CloudStartCheck | null
    error: string | null
  } | null>(null)
  const [pending, setPending] = useState(0)
  const latest = useRef(0)

  const check = useCallback(
    async (acceptUnpushed?: boolean): Promise<CloudStartCheck | null> => {
      if (!key) {
        return null
      }
      const { target, ...query }: CloudStartSubject = JSON.parse(key)
      const ticket = ++latest.current
      setPending((count) => count + 1)
      try {
        const result = await requestCloudStartCheck(target, {
          ...query,
          ...(acceptUnpushed ? { acceptUnpushed: true as const } : {})
        })
        // An accepted answer only lets Create go on; the notice keeps saying what stays behind.
        // A refusal is always shown, or Create would seem to do nothing.
        if (ticket === latest.current && (!acceptUnpushed || !result.ok)) {
          setAnswer({ key, result, error: null })
        }
        return result
      } catch (error) {
        if (ticket === latest.current) {
          setAnswer({ key, result: null, error: errorMessage(error) })
        }
        return null
      } finally {
        setPending((count) => count - 1)
      }
    },
    [key]
  )

  useEffect(() => {
    void check()
  }, [check])

  const current = answer && answer.key === key ? answer : null
  return {
    checking: key !== null && (pending > 0 || !current),
    result: current?.result ?? null,
    error: current?.error ?? null,
    check
  }
}
