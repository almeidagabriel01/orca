import React from 'react'
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { ProjectRunHostRow } from './ProjectRunHostSetting'
import {
  RUN_HOST_FIXTURE_PROJECT_ID,
  RUN_HOST_FIXTURE_REPO,
  openRunHostDropdown,
  runHostFixtureStore
} from './run-host-fixture-store'

/** The row exactly as the Project Settings hub mounts it, reading the seeded store. */
const render = (): React.JSX.Element => (
  <div className="p-3">
    <ProjectRunHostRow repo={RUN_HOST_FIXTURE_REPO} />
  </div>
)
const onVps = runHostFixtureStore({
  projectRunHostIds: { [RUN_HOST_FIXTURE_PROJECT_ID]: 'runtime:env-vps' }
})
// A fork.2 user could have saved an ssh alias here.
const staleAlias = runHostFixtureStore({
  projectRunHostIds: { [RUN_HOST_FIXTURE_PROJECT_ID]: 'ssh:github.com-client-a' }
})

export const wide = defineFixture({ width: 640, ...onVps, render })

export const narrow = defineFixture({ width: 340, ...onVps, render })

export const openWide = defineFixture({
  width: 640,
  ...runHostFixtureStore(),
  render,
  interact: openRunHostDropdown
})

export const staleAliasWide = defineFixture({ width: 640, ...staleAlias, render })

export const staleAliasNarrow = defineFixture({ width: 340, ...staleAlias, render })
