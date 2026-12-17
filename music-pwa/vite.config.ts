import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vite'

const apiTarget = process.env.JIOSAAVN_API_TARGET ?? 'http://127.0.0.1:3000'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['app-icon.svg', 'pwa-192.png', 'pwa-512.png'],
      manifest: {
        name: 'Raaga — Indian Music',
        short_name: 'Raaga',
        description: 'Discover Indian-language music and stream with JioSaavn.',
        id: '/',
        scope: '/',
        theme_color: '#090b0d',
        background_color: '#090b0d',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
          { src: '/app-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,ico,png,woff2}'],
        globIgnores: ['**/*.{mp3,m4a,aac,ogg,opus,wav,flac,m3u8,mpd,ts}'],
        navigateFallbackDenylist: [/^\/api(?:\/|$)/],
      },
      devOptions: { enabled: false },
    }),
  ],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: apiTarget, changeOrigin: true },
    },
  },
})
