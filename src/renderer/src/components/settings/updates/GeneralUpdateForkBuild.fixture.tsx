import { NEXT, about, narrow } from './general-update-settings-test-fixtures'

export const forkBuild = about({
  state: 'available',
  version: `${NEXT}-fork.1`,
  changelog: null,
  manualDownload: true
})
export const forkBuildNarrow = narrow(forkBuild)
export const forkBuildPending = about({
  state: 'not-available',
  forkBuildPending: { version: NEXT }
})
