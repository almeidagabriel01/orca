import { z } from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'

// A sender's reader salvages any value of a known key, so only the keys are storage's to close.
export const salvaged = lazyZodSchema(() => z.unknown().optional())
export const sender = lazyZodSchema(() =>
  z.object({
    party: z
      .object({
        address: salvaged,
        terminalHandle: salvaged,
        orcaSessionId: salvaged
      })
      .nullable()
      .optional(),
    name: salvaged,
    agent: salvaged,
    relation: salvaged,
    toConversation: salvaged,
    answerDeliveryId: salvaged,
    bot: salvaged,
    host: salvaged,
    botAvatar: salvaged,
    botId: salvaged,
    botHostId: salvaged,
    teammate: salvaged
  })
)
const orchestration = lazyZodSchema(() =>
  z.discriminatedUnion('message', [
    z.object({
      message: z.literal('mail-notice'),
      mailbox: salvaged,
      dispatchId: salvaged,
      messages: z
        .array(
          z.object({
            messageId: salvaged,
            runId: salvaged,
            from: salvaged,
            content: z
              .object({ subject: salvaged, body: salvaged, payload: salvaged })
              .nullable()
              .optional(),
            ownerSourced: salvaged
          })
        )
        .nullable()
        .optional(),
      itemOwner: z.object({ botId: salvaged, name: salvaged }).nullable().optional()
    }),
    z.object({
      message: z.literal('task'),
      runId: salvaged,
      taskId: salvaged,
      dispatchId: salvaged
    })
  ])
)
export const messageSource = lazyZodSchema(() =>
  z.object({
    kind: salvaged,
    senders: z.array(sender.nullable()).nullable().optional(),
    orchestration: orchestration.nullable().optional()
  })
)

export const storedConnectorDelivery = lazyZodSchema(() =>
  z.object({
    account: z.string(),
    conversation: z.object({ source: z.string(), externalId: z.string() }),
    deliveryId: z.string(),
    bindingId: z.string().optional(),
    carried: z.array(z.string()).optional(),
    directedSlack: z
      .array(
        z.object({
          deliveryId: z.string(),
          messageRef: z.string().min(1).max(2048).optional()
        })
      )
      .optional()
  })
)
