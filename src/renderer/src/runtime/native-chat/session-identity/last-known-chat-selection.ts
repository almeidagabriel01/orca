import {
  compatibleAgentModel,
  isModelCompatibleWithAgent
} from '../../../../../shared/agent-session/options/model-catalog/agent-model-compatibility'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { structuredAgentSessionHostKey } from '../host-capabilities/structured-agent-session-host-capability'

export type LastKnownChatSelection = {
  agent?: string
  /** `null` = confirmed following host default; `string` = pinned account; `undefined` = unconfirmed. */
  accountChoice?: string | null
  model?: string
  effort?: string
  updatedAt: number
}

type SelectionPatch = {
  agent?: string
  accountChoice?: string | null
  model?: string
  effort?: string | null
}

const STORAGE_KEY = 'orca:last-known-chat-selection:v1'
const MAX_ENTRIES = 500

const cache = new Map<string, LastKnownChatSelection>()
let hydrated = false

function storageAvailable(): Storage | null {
  try {
    return typeof localStorage === 'object' && localStorage !== null ? localStorage : null
  } catch {
    return null
  }
}

function keyOf(target: RuntimeClientTarget, sessionId: string): string {
  return `${structuredAgentSessionHostKey(target)}\u0000${sessionId}`
}

function hydrateOnce(): void {
  if (hydrated) {
    return
  }
  hydrated = true
  const storage = storageAvailable()
  if (!storage) {
    return
  }
  try {
    const raw = storage.getItem(STORAGE_KEY)
    if (!raw) {
      return
    }
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return
    }
    for (const item of parsed) {
      if (!Array.isArray(item) || item.length !== 2) {
        continue
      }
      const [key, value] = item
      if (typeof key !== 'string' || !value || typeof value !== 'object') {
        continue
      }
      const entry = value as Record<string, unknown>
      const agent = typeof entry.agent === 'string' && entry.agent ? entry.agent : undefined
      const saved = entry.accountChoice
      const accountChoice =
        saved === null || (typeof saved === 'string' && saved.length > 0) ? saved : undefined
      const rawModel = typeof entry.model === 'string' && entry.model ? entry.model : undefined
      const model = agent ? compatibleAgentModel(agent, rawModel) : rawModel
      const updatedAt = typeof entry.updatedAt === 'number' ? entry.updatedAt : 0
      cache.set(key, {
        ...(agent ? { agent } : {}),
        ...(accountChoice !== undefined ? { accountChoice } : {}),
        ...(model ? { model } : {}),
        ...(model && typeof entry.effort === 'string' && entry.effort
          ? { effort: entry.effort }
          : {}),
        updatedAt
      })
    }
  } catch {
    // Ignore malformed persisted cache.
  }
}

function persist(): void {
  const storage = storageAvailable()
  if (!storage) {
    return
  }
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify([...cache.entries()]))
  } catch {
    // Ignore quota or storage errors.
  }
}

function trimToLimit(): void {
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) {
      break
    }
    cache.delete(oldest)
  }
}

export function readLastKnownChatSelection(
  target: RuntimeClientTarget,
  sessionId: string
): LastKnownChatSelection | undefined {
  hydrateOnce()
  return cache.get(keyOf(target, sessionId))
}

export function rememberLastKnownChatSelection(
  target: RuntimeClientTarget,
  sessionId: string,
  patch: SelectionPatch
): void {
  if (!sessionId) {
    return
  }
  hydrateOnce()
  const key = keyOf(target, sessionId)
  const existing = cache.get(key)
  const agentChanged =
    patch.agent !== undefined && existing?.agent !== undefined && patch.agent !== existing.agent
  const nextAgent = patch.agent ?? existing?.agent
  const nextAccountChoice =
    patch.accountChoice !== undefined
      ? patch.accountChoice
      : agentChanged
        ? undefined
        : existing?.accountChoice
  const rawModel = patch.model ?? (agentChanged ? undefined : existing?.model)
  const nextModel =
    rawModel && (!nextAgent || isModelCompatibleWithAgent(nextAgent, rawModel))
      ? rawModel
      : undefined
  const nextEffort = nextModel
    ? patch.effort !== undefined
      ? patch.effort || undefined
      : !agentChanged && nextModel === existing?.model
        ? existing.effort
        : undefined
    : undefined
  if (
    existing &&
    existing.agent === nextAgent &&
    existing.accountChoice === nextAccountChoice &&
    existing.model === nextModel &&
    existing.effort === nextEffort
  ) {
    return
  }
  cache.delete(key)
  cache.set(key, {
    ...(nextAgent ? { agent: nextAgent } : {}),
    ...(nextAccountChoice !== undefined ? { accountChoice: nextAccountChoice } : {}),
    ...(nextModel ? { model: nextModel } : {}),
    ...(nextEffort ? { effort: nextEffort } : {}),
    updatedAt: Date.now()
  })
  trimToLimit()
  persist()
}

export function forgetLastKnownChatSelections(
  target: RuntimeClientTarget,
  sessionIds: readonly string[]
): void {
  hydrateOnce()
  let changed = false
  for (const sessionId of sessionIds) {
    if (cache.delete(keyOf(target, sessionId))) {
      changed = true
    }
  }
  if (changed) {
    persist()
  }
}

/** Authoritative active agent for frame 0: live host status, else last known for this session, else tab fallback. */
export function resolveStructuredChatActiveAgent(
  target: RuntimeClientTarget,
  sessionId: string,
  hostAgent: string | null | undefined,
  fallbackAgent: string
): string {
  return hostAgent ?? readLastKnownChatSelection(target, sessionId)?.agent ?? fallbackAgent
}

/** Resolves an existing chat's account choice on frame 0 without flashing the host default. */
export function resolveStructuredChatAccountChoice(args: {
  target: RuntimeClientTarget
  sessionId: string
  agent: string
  launching: boolean
  hostChoice: string | undefined
  hostStatusChoice: string | undefined
  optionsAnswerPresent: boolean
}): { choice: string | undefined; resolved: boolean } {
  if (args.launching) {
    return { choice: undefined, resolved: true }
  }
  const cached = readLastKnownChatSelection(args.target, args.sessionId)
  const hasCached =
    cached !== undefined &&
    (cached.agent === undefined || cached.agent === args.agent) &&
    cached.accountChoice !== undefined
  const cachedChoice = hasCached ? (cached.accountChoice ?? undefined) : undefined
  const choice =
    args.hostStatusChoice !== undefined &&
    (!args.optionsAnswerPresent || args.hostStatusChoice !== args.hostChoice)
      ? args.hostStatusChoice
      : args.optionsAnswerPresent
        ? args.hostChoice
        : (args.hostChoice ?? cachedChoice)
  return {
    choice,
    resolved: args.optionsAnswerPresent || args.hostStatusChoice !== undefined || hasCached
  }
}

export function resetLastKnownChatSelectionsForTests(): void {
  cache.clear()
  hydrated = true
  const storage = storageAvailable()
  try {
    storage?.removeItem(STORAGE_KEY)
  } catch {
    // Ignore storage errors in tests.
  }
}
