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
      includeAssets: ['app-icon.svg'],
      manifest: {
        name: 'VYBEON — Feel every frequency.',
        short_name: 'VYBEON',
        description: 'Feel every frequency. Stream music with VYBEON.',
        id: '/',
        scope: '/',
        theme_color: '#090910',
        background_color: '#090910',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/app-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' },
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
