import { expect, it } from 'vitest'
import { structuredAgentSessionSeedCatalog } from '../model-catalog/structured-agent-session-seed-catalog'
import { createStructuredSessionSelectionController } from '../selection/structured-agent-session-selection-operations'
import { createStructuredAgentSessionOptionState } from '../structured-agent-session-options'
import { createStructuredAgentSessionOptionsReadOwner } from './structured-agent-session-options-read-owner'

it('isolates option state across chat switches and ignores late catalogs or foreign models from another provider', async () => {
  const antigravityCatalog = structuredAgentSessionSeedCatalog('antigravity')
  const claudeCatalog = structuredAgentSessionSeedCatalog('claude')
  const reader = createStructuredAgentSessionOptionsReadOwner(
    createStructuredAgentSessionOptionState('antigravity', antigravityCatalog)
  )
  const firstOwner = ['antigravity', 'session-first']
  const secondOwner = ['claude', 'session-second']

  const detachFirst = reader.attach({
    owner: firstOwner,
    reset: ['first'],
    sessionId: 'session-first',
    fence: 1,
    seed: () => createStructuredAgentSessionOptionState('antigravity', antigravityCatalog),
    controller: createStructuredSessionSelectionController(() => {}),
    eligible: true,
    optionCatalog: antigravityCatalog,
    newLaunch: false,
    coherentCatalog: false,
    authority: () => 'host',
    isCurrent: () => true,
    request: async () => ({
      models: [{ id: 'gemini-4-neon', label: 'Gemini 4 Neon', isDefault: true, efforts: [] }],
      current: { model: 'gemini-4-neon', accountChoice: 'second' },
      acceptsImages: true
    })
  })
  await Promise.resolve()
  await Promise.resolve()

  expect(reader.isOwnedBy(firstOwner)).toBe(true)
  expect(reader.optionStateRef.current.record.values.model?.value).toBe('gemini-4-neon')
  // Before attach() runs for the newly selected chat, the reader reports it does not own the second chat.
  expect(reader.isOwnedBy(secondOwner)).toBe(false)

  detachFirst()
  const detachSecond = reader.attach({
    owner: secondOwner,
    reset: ['second'],
    sessionId: 'session-second',
    fence: 2,
    seed: () => createStructuredAgentSessionOptionState('claude', claudeCatalog),
    controller: createStructuredSessionSelectionController(() => {}),
    eligible: true,
    optionCatalog: claudeCatalog,
    newLaunch: false,
    coherentCatalog: false,
    authority: () => 'host',
    isCurrent: () => true,
    request: async () => ({
      models: [{ id: 'claude-opus-4-6', label: 'Opus 4.6', isDefault: true, efforts: [] }],
      current: { model: 'gemini-4-neon', accountChoice: 'third' },
      acceptsImages: true
    })
  })
  try {
    await Promise.resolve()
    await Promise.resolve()

    // Late Antigravity catalog must not overwrite Claude's catalog.
    reader.receiveCatalog(
      {
        origin: 'probe',
        fetchedAt: 2,
        models: [{ id: 'gemini-4-neon', label: 'Gemini 4 Neon', isDefault: true, efforts: [] }]
      },
      'settled',
      'antigravity'
    )

    expect(reader.isOwnedBy(secondOwner)).toBe(true)
    expect(reader.optionStateRef.current.record.agent).toBe('claude')
    expect(reader.optionStateRef.current.record.values.model).toBeUndefined()
    expect(reader.optionStateRef.current.accountChoice).toBe('third')
    expect(reader.optionStateRef.current.catalog?.models.map((m) => m.id)).toEqual([
      'claude-opus-4-6'
    ])
  } finally {
    detachSecond()
  }
})
