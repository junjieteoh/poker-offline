import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'rules', include: ['engine/**/*.test.ts', 'src/**/*.test.ts'] } },
      {
        // These run in Cloudflare's own runtime, with real rooms, storage and WebSockets.
        plugins: [cloudflareTest({ wrangler: { configPath: './wrangler.jsonc' } })],
        test: { name: 'server', include: ['worker/**/*.test.ts'] },
      },
    ],
  },
})
