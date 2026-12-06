import * as z from 'zod'

const PrepaidBalanceEntrySchema = z
  .object({
    currencyCode: z.string().min(1),
    total: z.number().finite(),
    granted: z.number().finite(),
    toppedUp: z.number().finite()
  })
  .passthrough()

export const PrepaidAccountBalanceSchema = z
  .object({
    available: z.boolean(),
    entries: z.array(PrepaidBalanceEntrySchema)
  })
  .passthrough()
