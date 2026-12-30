import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      // Vitest hands tests an empty string for a style file, unless `css` is on.
      { test: { name: 'rules', include: ['engine/**/*.test.ts', 'src/**/*.test.ts'], css: true } },
      {
        // These run in Cloudflare's own runtime, with real rooms, storage and WebSockets.
        plugins: [cloudflareTest({ wrangler: { configPath: './wrangler.jsonc' } })],
        test: { name: 'server', include: ['worker/**/*.test.ts'] },
      },
    ],
  },
})
