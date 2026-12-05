import { defineConfig } from '@playwright/test'

/**
 * End-to-end tests (B18.1): the real Electron app against the Next dev server.
 * `npm run test:e2e` builds the main process, starts (or reuses) `next dev` on :3000 and runs
 * tests/e2e. The app opens with a fresh user-data folder per run, so settings and recent files
 * of the developer are not touched.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  // A stuck action fails on its own (with the locator it waited for) instead of the whole test timing out.
  use: { actionTimeout: 20_000 },
  webServer: {
    command: 'npm run build:electron && npm run dev:next',
    url: 'http://localhost:3000',
    reuseExistingServer: true,
    timeout: 180_000,
  },
})
