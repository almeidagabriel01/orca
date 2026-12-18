import { baseModelId } from './model-id-label'

const CLAUDE_FOREIGN_MODEL =
  /^(?:gemini(?:[-/._]|$)|gpt(?:[-/._]|$)|codex(?:[-/._]|$)|o[134](?:[-/._]|$)|grok(?:[-/._]|$)|deepseek(?:[-/._]|$)|qwen(?:[-/._]|$)|kimi(?:[-/._]|$))/i

const CODEX_FOREIGN_MODEL =
  /^(?:gemini(?:[-/._]|$)|claude(?:[-/._]|$)|opus(?:[-/._]|$)|sonnet(?:[-/._]|$)|haiku(?:[-/._]|$)|opusplan$)/i

/** False when `modelId` belongs to another single-vendor provider's namespace and cannot run on `agent`. */
export function isModelCompatibleWithAgent(
  agent: string,
  modelId: string | null | undefined
): boolean {
  if (!modelId) {
    return true
  }
  const normalized = baseModelId(modelId)
  if (!normalized) {
    return true
  }
  if (agent === 'claude') {
    return !CLAUDE_FOREIGN_MODEL.test(normalized)
  }
  if (agent === 'codex') {
    return !CODEX_FOREIGN_MODEL.test(normalized)
  }
  return true
}

/** Returns `modelId` when compatible with `agent`, else `undefined`. */
export function compatibleAgentModel(
  agent: string,
  modelId: string | undefined
): string | undefined {
  return modelId && isModelCompatibleWithAgent(agent, modelId) ? modelId : undefined
}

/** Returns the first candidate model compatible with `agent`, else `undefined`. */
export function firstCompatibleAgentModel(
  agent: string,
  ...candidates: (string | undefined)[]
): string | undefined {
  for (const modelId of candidates) {
    if (modelId && isModelCompatibleWithAgent(agent, modelId)) {
      return modelId
    }
  }
  return undefined
}

/** Drops `model` from a saved options map when it belongs to another provider. */
export function withoutForeignAgentModel(
  agent: string,
  options: Readonly<Record<string, string>>
): Readonly<Record<string, string>> {
  if (options.model === undefined || isModelCompatibleWithAgent(agent, options.model)) {
    return options
  }
  const { model: _dropped, ...rest } = options
  return rest
}
