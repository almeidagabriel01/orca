import type { NineRouterChange, NineRouterStatus } from '#shared/nine-router/nine-router-contract'
import { parseNineRouterStatus } from '#shared/nine-router/nine-router-status'
import { resolveNineRouterBaseUrl } from '#shared/nine-router/nine-router-settings'
import { readNineRouterKeyFile } from './nine-router-launch'

/** One call to the 9router's Orca API with this host's key; null without a key or an answer. */
async function callNineRouter(
  baseUrl: string | undefined,
  path: string,
  patch?: Record<string, unknown>,
  home?: string
): Promise<Response | null> {
  const key = await readNineRouterKeyFile(home)
  if (!key) {
    return null
  }
  try {
    return await fetch(`${resolveNineRouterBaseUrl(baseUrl)}/api/orca/${path}`, {
      method: patch ? 'PATCH' : 'GET',
      headers: {
        Authorization: `Bearer ${key}`,
        ...(patch ? { 'Content-Type': 'application/json' } : {})
      },
      ...(patch ? { body: JSON.stringify(patch) } : {}),
      signal: AbortSignal.timeout(15_000)
    })
  } catch {
    // The error is dropped: nothing about the request, key included, is logged.
    return null
  }
}

async function statusOf(response: Response | null): Promise<NineRouterStatus | null> {
  return response?.ok ? parseNineRouterStatus(await response.json().catch(() => null)) : null
}

/** Null when this host has no key, or its 9router is down or too old to have the API. */
export async function readNineRouterStatus(
  baseUrl: string | undefined,
  home?: string
): Promise<NineRouterStatus | null> {
  return statusOf(await callNineRouter(baseUrl, 'status', undefined, home))
}

export async function changeNineRouter(
  baseUrl: string | undefined,
  path: string,
  patch: Record<string, unknown>,
  home?: string
): Promise<NineRouterChange> {
  const response = await callNineRouter(baseUrl, path, patch, home)
  const status = await statusOf(response)
  if (status) {
    return { ok: true, status }
  }
  return { ok: false, error: response?.status === 409 ? 'last_active_account' : 'unavailable' }
}
