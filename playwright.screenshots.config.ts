import { defineConfig } from '@playwright/test'

/**
 * Documentation screenshots (`npm run docs:screenshots`): opens the real Electron app once per
 * interface language and saves one image per help topic in public/images/docs/<language>/.
 * Not part of `npm run test:e2e`: it writes files to the repository.
 */
export default defineConfig({
  testDir: 'tests/screenshots',
  timeout: 300_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { actionTimeout: 15_000 },
  webServer: {
    command: 'npm run build:electron && npm run dev:next',
    url: 'http://localhost:3000',
    reuseExistingServer: true,
    timeout: 180_000,
  },
})
