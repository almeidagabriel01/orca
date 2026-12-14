/** Assinatura fixa na VPS por falha de ambiente no Mac. */
export type PinnedSignature = {
  signature: string
  label: string
  reason: string
  since: number
  expiresAt: number | null
}
