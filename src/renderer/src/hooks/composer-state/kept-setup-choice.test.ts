// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import type { Repo } from '#shared/repository/repo-types'
import { composerSnapshotSource, type ComposerChoices } from './composer-choices'
import type { ComposerGroups } from './composer-groups'
import { useSetupScript } from './workspace-setup/use-setup-script'

const repo = {
  id: 'r',
  hookSettings: { setupRunPolicy: 'run-by-default', scripts: { setup: 'x' } }
} as unknown as Repo

function renderSetupChoice(initial: { inCloud: boolean; reopenedWith?: ComposerChoices }) {
  const reopened = initial.reopenedWith
  return renderHook(
    ({ inCloud }) => {
      const setupScript = useSetupScript({
        repoId: 'r',
        selectedRepo: repo,
        executionHostId: null,
        runtimeEnvironmentId: null,
        support: 'supported',
        enabled: false,
        initialChoice: reopened
          ? {
              repoId: 'r',
              hostId: null,
              here: reopened.setupDecision,
              cloud: reopened.cloudSetupDecision
            }
          : null,
        runsInCloud: inCloud,
        isRestoredTarget: false,
        keepsChoice: true
      })
      const groups = {
        runtimeTargetSelection: { repoId: 'r' },
        sourceContextState: { name: '', note: '' },
        workspaceIdentityState: {},
        sparseCheckout: {},
        setupScript
      } as unknown as ComposerGroups
      return {
        setupDecision: setupScript.decision,
        chooseSetupDecision: setupScript.setDecision,
        choices: composerSnapshotSource(groups).choices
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
