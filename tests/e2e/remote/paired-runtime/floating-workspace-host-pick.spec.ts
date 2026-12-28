import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test, type Locator } from '@stablyai/playwright-test'
import { cleanupE2EDaemons } from '../../desktop/electron-fixtures/electron-process-shutdown'
import { cliServeProfile, startCliServe, type CliServe } from './client-hosts/orca-serve-cli-host'
import {
  launchPairedElectronClient,
  type PairedElectronClient
} from './client-hosts/paired-electron-client'

const FLOATING = 'global-floating-terminal'

/** Held past the menu’s closing animation, whose rows still take a click. */
async function press(target: Locator): Promise<void> {
  await target.hover()
  await target.click({ delay: 400, timeout: 5_000 })
}

test('a press on the empty floating panel’s server row picks it', async () => {
  test.setTimeout(6 * 60_000)
  const root = mkdtempSync(path.join(tmpdir(), 'orca-floating-pick-'))
  const profile = cliServeProfile(root)
  let serve: CliServe | null = null
  let client: PairedElectronClient | null = null
  try {
    serve = await startCliServe(profile)
    const { url } = serve.readiness.pairing as { url: string }
    client = await launchPairedElectronClient({ pairingUrl: url }, test.info(), 'Dev box')
    const { page } = client
    const server = `runtime:${client.environmentId}`
    await page.evaluate(async () => {
      await window.__store!.getState().updateSettings({ floatingTerminalEnabled: true })
      window.dispatchEvent(new Event('orca-toggle-floating-terminal'))
    })
    const panel = page.locator('[data-floating-terminal-panel]')
    const picker = panel.getByRole('button', { name: /^Open terminals and agents on/ })
    const row = page.getByRole('menuitemradio', { name: /Dev box/ })
    await expect(async () => {
      await picker.click()
      await expect(row).toBeEnabled({ timeout: 2_000 })
    }).toPass({ timeout: 60_000 })

    await press(row)
    await expect(picker).toContainText('Dev box')

    await panel.getByRole('button', { name: /^New Terminal/ }).click()
    await expect
      .poll(() =>
        page.evaluate(
          (id) =>
            (window.__store!.getState().unifiedTabsByWorktree[id] ?? []).map(
              (tab) => tab.executionHostId
            ),
          FLOATING
        )
      )
      .toEqual([server])
  } finally {
    await client?.dispose().catch(() => undefined)
    await serve?.stop().catch(() => undefined)
    await cleanupE2EDaemons(profile.userDataDir).catch(() => undefined)
    rmSync(root, { recursive: true, force: true })
  }
})
