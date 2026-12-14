import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { ManagedDataAccountsState } from '../../shared/agent-accounts/managed-account-types'

/** `accounts.json` for one provider; `signedOutAt` is set only after Orca saw a sign-in fail. */
export const managedDataAccountStateSchema = lazyZodSchema(() =>
  z.object({
    accounts: z
      .array(
        z.object({
          id: z.uuid(),
          label: z.string().min(1).max(120),
          integrations: z.array(z.string()).max(64),
          createdAt: z.number(),
          signedOutAt: z.number().optional()
        })
      )
      .max(64),
    activeAccountId: z.uuid().nullable(),
    systemDefaultLabel: z.string().min(1).max(120).optional()
  })
)

/** `id`'s sign-in mark set to `at` (none clears it); null when nothing changes. */
export function signedOutAccountsState(
  state: ManagedDataAccountsState,
  id: string,
  at: number | undefined
): ManagedDataAccountsState | null {
  const accounts: ManagedDataAccountsState['accounts'] = state.accounts.map(
    ({ signedOutAt: prior, ...rest }) => {
      const signedOutAt = rest.id.toLowerCase() === id.toLowerCase() ? at : prior
      return signedOutAt === undefined ? rest : { ...rest, signedOutAt }
    }
  )
  const changed = accounts.some((a, i) => a.signedOutAt !== state.accounts[i]?.signedOutAt)
  return changed ? { ...state, accounts } : null
}
