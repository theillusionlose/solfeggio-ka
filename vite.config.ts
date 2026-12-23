import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['images/*.png', 'audio/*.mp3'],
      manifest: {
        name: 'სოლფეჯიო — სამკურნალო სიხშირეები და მედიტაცია',
        short_name: 'სოლფეჯიო',
        description: 'ოფლაინ სოლფეჯიო სიხშირეები, ჩაკრების ბალანსირება, ბინაურალური რიტმები, პრანაიამა და ქართული მედიტაციები',
        theme_color: '#070B19',
        background_color: '#070B19',
        display: 'standalone',
        orientation: 'portrait',
        lang: 'ka',
        icons: [
          {
            src: 'images/app-icon.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,mp3,woff2}'],
        maximumFileSizeToCacheInBytes: 15 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: /\/audio\/music\/.*\.m4a$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'solfeggio-music-v1',
              expiration: {
                maxEntries: 20,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    host: true,
  },
});
