import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { queueTargetFor } from '@/components/status-bar/resources/popover/queue-offload-state'
import type { ParamValue } from '../../../../../shared/job-scheduler/vps-heavy-params'

const RPC_TIMEOUT_MS = 8_000

type ParamsReply = { values: Record<string, ParamValue> }

export type QueueParams = {
  /** O que vale no host (native.json, senão o padrão); null enquanto não respondeu. */
  values: Record<string, ParamValue> | null
  /** Grava no native.json do host e vale na hora; `null` apaga a chave (volta ao padrão). */
  set: (patch: Record<string, ParamValue>) => void
}

const getParams = (hostId: string): Promise<ParamsReply> =>
  callRuntimeRpc<ParamsReply>(
    queueTargetFor(hostId),
    'queue.getParams',
    {},
    { timeoutMs: RPC_TIMEOUT_MS, background: true }
  )

/** Parâmetros do vps-heavy do host da fila. `preview` troca o RPC por valores fixos (fixture). */
export function useQueueParams(
  preview?: Record<string, ParamValue>,
  hostId = 'local'
): QueueParams {
  const t = useTranslate()
  const pending = useRef(Promise.resolve())
  const version = useRef(0)
  const [values, setValues] = useState<Record<string, ParamValue> | null>(preview ?? null)
  useEffect(() => {
    if (preview) {
      return
    }
    let cancelled = false
    const current = version.current
    void getParams(hostId).then(
      (reply) => !cancelled && current === version.current && setValues(reply.values),
      () => {
        // Host sem `queue.getParams` (versão antiga): o grupo fica de fora.
      }
    )
    return () => {
      cancelled = true
    }
  }, [preview, hostId])
  const set = useCallback(
    (patch: Record<string, ParamValue>) => {
      if (Object.keys(patch).length === 0) {
        return
      }
      setValues((current) => (current ? { ...current, ...patch } : current))
      if (preview) {
        return
      }
      const current = ++version.current
      // Serialize writes and keep newer edits visible until the last reply.
      pending.current = pending.current.then(async () => {
        try {
          const reply = await callRuntimeRpc<ParamsReply>(
            queueTargetFor(hostId),
            'queue.setParams',
            { patch },
            { timeoutMs: RPC_TIMEOUT_MS }
          )
          if (current === version.current) {
            setValues(reply.values)
          }
        } catch {
          toast.error(t('jobQueue.params.saveFailed', 'Could not save queue parameters.'))
          const reply = await getParams(hostId).catch(() => null)
          if (current === version.current) {
            setValues(reply?.values ?? null)
          }
        }
      })
    },
    [preview, hostId, t]
  )
  return { values, set }
}
