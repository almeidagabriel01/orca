import { z } from 'zod'
import { ownBotHost } from '@/lib/bot-hosts'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'

const OwnStatus = z.object({
  hostDescriptor: z.looseObject({ installationId: z.string() }).nullish()
})

// This computer's installation id, read once: a handoff names its source host by it.
let ownInstallation: Promise<string | null> | null = null

export function readOwnInstallation(): Promise<string | null> {
  ownInstallation ??= callRuntimeRpc(ownBotHost().target, 'status.get', {})
    .then((status) => OwnStatus.safeParse(status).data?.hostDescriptor?.installationId ?? null)
    .catch(() => {
      ownInstallation = null
      return null
    })
  return ownInstallation
}
