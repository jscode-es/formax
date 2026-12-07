import { _electron as electron, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

/**
 * Launches the app (dev build) with an empty user-data folder; returns it and its window.
 * `settings` are written to that folder's settings.json before the app starts (language…).
 */
export async function launchApp(settings: Record<string, unknown> = {}): Promise<{ app: ElectronApplication; page: Page }> {
  const userData = mkdtempSync(path.join(tmpdir(), 'formax-e2e-'))
  // Otherwise every run downloads the assistant's local model (~1 GB) at boot.
  writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ localLlmAuto: false, ...settings }))
  const app = await electron.launch({
    // Keep painting when the window is hidden behind the terminal: Chromium stops animation frames
    // in occluded windows, and Playwright waits for them before typing or clicking (it hangs).
    args: ['.', `--user-data-dir=${userData}`, '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'],
    env: { ...process.env, NODE_ENV: 'development' },
  })
  // Main-process output in the test log: helps when the app never shows its window.
  app.process().stdout?.on('data', (d: Buffer) => process.stdout.write(`[app] ${d.toString()}`))
  app.process().stderr?.on('data', (d: Buffer) => process.stdout.write(`[app] ${d.toString()}`))
  const page = await test.step('wait for the main window', () => app.firstWindow())
  await page.waitForLoadState('domcontentloaded')
  // The workbench is ready when the activity bar is there.
  await test.step('wait for the workbench', () => page.getByRole('navigation').first().waitFor())
  return { app, page }
}

/**
 * Ends the app without the close handshake: closing asks the renderer about unsaved changes, and
 * a test that edited the scene would wait on that dialog until the timeout.
 */
export async function quitApp(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => {})
  await app.close().catch(() => {})
}

/** Runs a command palette entry by searching its label (Spanish UI by default). */
export async function runFromPalette(page: Page, query: string): Promise<void> {
  await test.step(`palette: ${query}`, async () => {
    await page.keyboard.press('Control+Shift+P')
    const input = page.getByRole('combobox', { name: 'Paleta de comandos' })
    await input.fill(query)
    await page.getByRole('option').first().waitFor()
    await page.keyboard.press('Enter')
    // While the dialog closes the input keeps focus, and global shortcuts ignore keys typed into it.
    await input.waitFor({ state: 'detached' })
  })
}
