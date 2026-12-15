import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { googleTravelDemo } from './scripts/google-travel-demo'

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwind(), googleTravelDemo(loadEnv(mode, process.cwd()).VITE_GOOGLE_MAPS_DEMO_KEY?.trim()), VitePWA({
    strategies: 'injectManifest',
    srcDir: 'src/pwa',
    filename: 'sw.ts',
    injectRegister: null,
    manifest: {
      name: 'TripSync',
      short_name: 'TripSync',
      description: '一起規劃旅程、收藏景點與安排每天的行程。',
      lang: 'zh-Hant',
      id: '/',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      theme_color: '#f7f8f4',
      background_color: '#f7f8f4',
      icons: [
        { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    injectManifest: {
      globPatterns: [
        'index.html', 'offline.html', 'manifest.webmanifest', '{assets,fonts}/**/*.{js,css,woff,woff2}',
        'icons/*.png', 'kaohsiung-sizihwan.webp', 'taiwan-coast.jpg', 'place-catalog-v1.json',
      ],
    },
  })],
}))
