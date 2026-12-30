import { defineConfig } from '@playwright/test'

// This starts its own server. Set POKER_URL to test one that is already running, or a deployed copy.
const deployed = process.env.POKER_URL
const local = 'http://127.0.0.1:5176'

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  use: {
    baseURL: deployed ?? local,
    viewport: { width: 390, height: 844 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: deployed ? undefined : { command: 'npm run dev -- --port 5176', url: local },
})
