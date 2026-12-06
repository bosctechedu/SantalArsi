import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.ico',
          'favicon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'bosc-logo.png'
        ],
        manifest: {
          id: '/',
          name: 'Santal आ़रसी — Santali Language & Heritage Platform',
          short_name: 'Santal आ़रसी',
          description:
            'Complete offline & online Santali language suite with 154 modules, 10,000+ dictionary, virtual keyboard, real CBT exams, and cultural archives by BOSC Tech & Edu.',
          theme_color: '#ffffff',
          background_color: '#f8fafc',
          display: 'standalone',
          orientation: 'any',
          dir: 'ltr',
          lang: 'hi',
          scope: '/',
          start_url: '/',
          prefer_related_applications: false,
          categories: ['education', 'books', 'reference'],
          shortcuts: [
            {
              name: 'ऑल टेक्स्ट रीडर',
              short_name: 'Text Reader',
              url: '/?tab=universal_text_reader',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }]
            },
            {
              name: 'संताली व्याकरण कोर्स',
              short_name: 'Grammar',
              url: '/?tab=santali_grammar_course',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }]
            },
            {
              name: 'प्रतियोगी परीक्षा हब',
              short_name: 'Exam Hub',
              url: '/?tab=santali_exam_prep_jpsc',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }]
            }
          ],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable'
            }
          ]
        },
        workbox: {
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//],
          maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,json}'],
          globIgnores: ['**/_routes.json', '**/lexicon/**'],
          runtimeCaching: [
            {
              urlPattern: /^\/api\/.*/i,
              handler: 'NetworkOnly'
            },
            {
              urlPattern: ({ request }) => request.destination === 'document',
              handler: 'NetworkFirst',
              options: {
                cacheName: 'hor-katha-pages-cache',
                networkTimeoutSeconds: 3,
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 30
                }
              }
            },
            {
              urlPattern: /\.(?:png|jpg|jpeg|svg|webp|woff2?)$/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'hor-katha-media-assets',
                expiration: {
                  maxEntries: 250,
                  maxAgeSeconds: 60 * 60 * 24 * 60
                },
                cacheableResponse: {
                  statuses: [0, 200]
                }
              }
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'google-fonts-stylesheets'
              }
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-webfonts',
                expiration: {
                  maxEntries: 30,
                  maxAgeSeconds: 60 * 60 * 24 * 365
                },
                cacheableResponse: {
                  statuses: [0, 200]
                }
              }
            }
          ]
        },
        devOptions: {
          enabled: false
        }
      })
    ],
    resolve: {
      dedupe: ['react', 'react-dom', 'scheduler'],
      alias: {
        '@': path.resolve(__dirname, '.')
      }
    },
    esbuild: {
      legalComments: 'none',
      drop: ['debugger']
    },
    build: {
      target: 'es2020',
      minify: true,
      cssMinify: true,
      sourcemap: false,
      reportCompressedSize: false,
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (
              id.includes('node_modules/react/') ||
              id.includes('node_modules/react-dom/') ||
              id.includes('node_modules/scheduler/')
            ) {
              return 'vendor-react';
            }
            if (id.includes('node_modules/lucide-react/')) {
              return 'vendor-icons';
            }
            if (
              id.includes('src/data/lexiconGenerator') ||
              id.includes('src/data/santaliLexiconExpanded') ||
              id.includes('src/data/dailyVocabulary')
            ) {
              return 'santali-lexicon-expanded';
            }
            if (id.includes('src/data/santaliData')) return 'santali-lexicon-data';
            if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) {
              return 'vendor-firebase';
            }
            if (id.includes('node_modules/tesseract')) return 'vendor-ocr';
            if (id.includes('node_modules/qrcode')) return 'vendor-qr';
          }
        }
      }
    },
    server: {
      // HMR is disabled in AI Studio container/iFrame environment
      hmr: false,
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {}
    }
  };
});
