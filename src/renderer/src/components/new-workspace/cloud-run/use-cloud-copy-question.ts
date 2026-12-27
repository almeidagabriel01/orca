import { useCallback, useState } from 'react'
import {
  rememberCloudAccountName,
  requestCloudCopyConsent
} from '@/runtime/native-chat/requests/cloud-run-requests'
import type { CloudStartProblem } from '../../../../../shared/agent-launch/cloud/cloud-run-contract'
import type { CloudStartSubject } from './use-cloud-start-check'

type CopyProblem = Extract<CloudStartProblem, { code: 'cloud_copy_needs_owner' }>

/** Holds the copy question open until the person answers it, and saves the answer. */
export function useCloudCopyQuestion(): {
  open: boolean
  /** Resolves true only when the person allowed the copy and the host saved it. */
  ask: (subject: CloudStartSubject, problem: CopyProblem) => Promise<boolean>
  answer: (value: 'allowed' | 'denied' | null) => void
} {
  const [pending, setPending] = useState<{
    resolve: (value: 'allowed' | 'denied' | null) => void
  } | null>(null)
  const ask = useCallback(
    async (subject: CloudStartSubject, problem: CopyProblem): Promise<boolean> => {
      const value = await new Promise<'allowed' | 'denied' | null>((resolve) =>
        setPending({ resolve })
      )
      setPending(null)
      if (!value) {
        return false
      }
      await requestCloudCopyConsent(subject.target, {
        repo: subject.repo,
        accountKey: problem.accountKey,
        value
      })
      if (value === 'allowed') {
        rememberCloudAccountName(problem.accountKey, problem.account)
      }
      return value === 'allowed'
    },
    []
  )
  const answer = useCallback(
    (value: 'allowed' | 'denied' | null) => pending?.resolve(value),
    [pending]
  )
  return { open: pending !== null, ask, answer }
}
