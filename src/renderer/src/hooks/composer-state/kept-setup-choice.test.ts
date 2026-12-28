// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import { useComposerAsyncState } from './async-composer-state'
import { composerSnapshotSource, type ComposerChoices } from './composer-choices'
import type { ComposerGroups } from './composer-groups'
import { useSourcePrefetchEffects } from './linked-work-items/source-prefetch-effects'

function renderSetupChoice(initial: { inCloud: boolean; reopenedWith?: ComposerChoices }) {
  return renderHook(
    ({ inCloud }) => {
      const given = {
        composerTargetStore: {
          keepsSetupChoice: true,
          initialRepoId: 'r',
          initialChoices: initial.reopenedWith
        },
        runtimeTargetSelection: { repoId: 'r' },
        sourceContextState: { name: '', note: '' },
        workspaceIdentityState: {},
        sparseCheckout: {},
        cloudRunState: { selected: inCloud },
        derivedComposerState: { setupConfig: { command: 'x' }, setupPolicy: 'run-by-default' }
      } as unknown as ComposerGroups
      const asyncComposerState = useComposerAsyncState(given)
      useSourcePrefetchEffects({ ...given, asyncComposerState })
      return {
        ...asyncComposerState,
        choices: composerSnapshotSource({ ...given, asyncComposerState }).choices
      }
    },
    { initialProps: { inCloud: initial.inCloud } }
  )
}

it('keeps setup on once it is turned on for a cloud run', () => {
  const { result } = renderSetupChoice({ inCloud: true })
  expect(result.current.setupDecision).toBe('skip')
  act(() => result.current.chooseSetupDecision('run'))
  expect(result.current.setupDecision).toBe('run')
})

it('keeps the choice for this computer and the one for the cloud apart', () => {
  const { result, rerender } = renderSetupChoice({ inCloud: false })
  expect(result.current.setupDecision).toBe('run')
  act(() => result.current.chooseSetupDecision('skip'))
  rerender({ inCloud: true })
  act(() => result.current.chooseSetupDecision('run'))
  rerender({ inCloud: false })
  expect(result.current.setupDecision).toBe('skip')
  rerender({ inCloud: true })
  expect(result.current.setupDecision).toBe('run')
})

it('starts a cloud run with setup off when it was turned on for this computer', () => {
  const { result, rerender } = renderSetupChoice({ inCloud: false })
  act(() => result.current.chooseSetupDecision('run'))
  rerender({ inCloud: true })
  expect(result.current.setupDecision).toBe('skip')
})

it('reopens a saved form with the choice made for each place', () => {
  const saved = renderSetupChoice({ inCloud: false })
  act(() => saved.result.current.chooseSetupDecision('skip'))
  saved.rerender({ inCloud: true })
  act(() => saved.result.current.chooseSetupDecision('run'))

  const { result, rerender } = renderSetupChoice({
    inCloud: true,
    reopenedWith: saved.result.current.choices
  })
  expect(result.current.setupDecision).toBe('run')
  rerender({ inCloud: false })
  expect(result.current.setupDecision).toBe('skip')
})
