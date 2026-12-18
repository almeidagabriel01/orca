import { describe, expect, it } from 'vitest'
import { compatibleAgentModel, isModelCompatibleWithAgent } from './agent-model-compatibility'

describe('agent model compatibility', () => {
  it('rejects foreign vendor models on single-vendor agents', () => {
    expect(isModelCompatibleWithAgent('claude', 'gemini-4-neon')).toBe(false)
    expect(isModelCompatibleWithAgent('claude', 'gemini-4-neon-high')).toBe(false)
    expect(isModelCompatibleWithAgent('claude', 'gpt-5.4')).toBe(false)
    expect(isModelCompatibleWithAgent('claude', 'codex-mini')).toBe(false)
    expect(compatibleAgentModel('claude', 'gemini-4-neon')).toBeUndefined()

    expect(isModelCompatibleWithAgent('codex', 'gemini-4-neon')).toBe(false)
    expect(isModelCompatibleWithAgent('codex', 'claude-opus-4-6')).toBe(false)
    expect(isModelCompatibleWithAgent('codex', 'sonnet')).toBe(false)
    expect(compatibleAgentModel('codex', 'claude-opus-4-6')).toBeUndefined()
  })

  it('accepts native models and multi-vendor agent models', () => {
    expect(isModelCompatibleWithAgent('claude', 'claude-opus-4-6')).toBe(true)
    expect(isModelCompatibleWithAgent('claude', 'opus[1m]')).toBe(true)
    expect(isModelCompatibleWithAgent('claude', 'sonnet')).toBe(true)
    expect(compatibleAgentModel('claude', 'claude-sonnet-4-6')).toBe('claude-sonnet-4-6')

    expect(isModelCompatibleWithAgent('codex', 'gpt-5.4')).toBe(true)
    expect(isModelCompatibleWithAgent('codex', 'o3')).toBe(true)

    expect(isModelCompatibleWithAgent('antigravity', 'gemini-4-neon')).toBe(true)
    expect(isModelCompatibleWithAgent('antigravity', 'claude-opus-4-6')).toBe(true)
    expect(isModelCompatibleWithAgent('opencode', 'gemini-4-neon')).toBe(true)
  })
})
