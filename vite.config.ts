import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  server: {
    host: '127.0.0.1',
    strictPort: true,
    cors: false,
    headers: { 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' },
    fs: {
      // Keep Vite's default exclusions and protect local Worker state and test traces.
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem,key,p12,pfx,cer,der}',
        '.npmrc',
        '.yarnrc.yml',
        '**/.git/**',
        '.dev.vars',
        '.dev.vars.*',
        '**/.wrangler/**',
        '**/test-results/**',
        '**/playwright-report/**',
      ],
    },
  },
  plugins: [
    react(),
    cloudflare(),
    VitePWA({
      registerType: 'prompt',
      manifest: {
        name: 'Poker Offline',
        short_name: 'Poker Offline',
        description: 'Physical cards, virtual chips.',
        theme_color: '#102d26',
        background_color: '#102d26',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: '/maskable.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
      },
    }),
  ],
})
