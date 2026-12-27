/** How many cloud workers one chat may have running; each spends the plan of the person's account. */
export const CLOUD_WORKERS_PER_CHAT_DEFAULT = 2

export function resolveCloudWorkersPerChat(saved: number | undefined): number {
  return saved !== undefined && Number.isSafeInteger(saved) && saved >= 1
    ? saved
    : CLOUD_WORKERS_PER_CHAT_DEFAULT
}
