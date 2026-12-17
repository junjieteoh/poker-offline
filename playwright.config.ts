import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests',
  timeout: 60000,
  workers: 1,
  retries: 0,
  use: {
    baseURL: process.env.POKER_SMOKE_URL ?? 'http://127.0.0.1:5176',
    viewport: { width: 390, height: 844 },
    launchOptions: process.env.POKER_BROWSER_CHANNEL ? { channel: process.env.POKER_BROWSER_CHANNEL } : {},
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
})
