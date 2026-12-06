import type { AiVaultSearchHit } from '../../../shared/ai-vault/search/ai-vault-search-types'

export function byRecencyDescending(left: AiVaultSearchHit, right: AiVaultSearchHit): number {
  const leftMs = updatedAtMs(left)
  const rightMs = updatedAtMs(right)
  if (leftMs === rightMs) {
    return 0
  }
  return leftMs === null ? 1 : rightMs === null ? -1 : rightMs - leftMs
}

function updatedAtMs(hit: AiVaultSearchHit): number | null {
  const parsed = hit.updatedAt === null ? Number.NaN : Date.parse(hit.updatedAt)
  return Number.isNaN(parsed) ? null : parsed
}

export async function withLegTimeout<T>(
  pending: Promise<T>,
  timeoutMs: number | undefined
): Promise<T> {
  if (timeoutMs === undefined) {
    return pending
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      pending,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Session search host timed out.')), timeoutMs)
      })
    ])
  } finally {
    clearTimeout(timer)
  }
}
