import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

/** Launches the app (dev build) with an empty user-data folder; returns it and its window. */
export async function launchApp(): Promise<{ app: ElectronApplication; page: Page }> {
  const userData = mkdtempSync(path.join(tmpdir(), 'formax-e2e-'))
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${userData}`],
    env: { ...process.env, NODE_ENV: 'development' },
  })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  // The workbench is ready when the activity bar is there.
  await page.getByRole('navigation').first().waitFor()
  return { app, page }
}

/** Runs a command palette entry by searching its label (Spanish UI by default). */
export async function runFromPalette(page: Page, query: string): Promise<void> {
  await page.keyboard.press('Control+Shift+P')
  const input = page.getByRole('combobox')
  await input.fill(query)
  await page.getByRole('option').first().waitFor()
  await page.keyboard.press('Enter')
}
