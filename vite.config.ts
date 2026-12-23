import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  const rawBase = env.VITE_BASE_PATH ?? '/';
  const normalizedBase =
    rawBase === '/' || rawBase.trim() === ''
      ? '/'
      : `/${rawBase.replace(/^\/+|\/+$/g, '')}/`;

  return {
    base: normalizedBase,
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: 'auto',
        manifest: false,
        devOptions: {
          enabled: false,
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,wasm,webmanifest}'],
          maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
          navigateFallback: `${normalizedBase}index.html`,
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
        },
      }),
    ],
    worker: {
      format: 'es',
    },
    optimizeDeps: {
      exclude: ['cubing'],
    },
    build: {
      // Avoid injecting DOM `document.getElementsByTagName` preload helpers into cubing.js Web Workers
      modulePreload: false,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (
              id.includes('/node_modules/react/') ||
              id.includes('/node_modules/react-dom/') ||
              id.includes('/node_modules/scheduler/')
            ) {
              return 'vendor-react';
            }
            if (id.includes('/node_modules/dexie/')) {
              return 'vendor-dexie';
            }
            if (
              id.includes('/node_modules/gan-web-bluetooth/') ||
              id.includes('/node_modules/rxjs/') ||
              id.includes('/node_modules/aes-js/') ||
              id.includes('/node_modules/tslib/')
            ) {
              return 'vendor-ble';
            }
            if (id.includes('/node_modules/lucide-react/')) {
              return 'vendor-icons';
            }
            if (
              id.includes('/node_modules/ts-fsrs/') ||
              id.includes('/node_modules/zustand/') ||
              id.includes('/node_modules/@tanstack/')
            ) {
              return 'vendor-state';
            }
            return undefined;
          },
        },
      },
    },
    test: {
      globals: false,
      environment: 'jsdom',
      setupFiles: ['./tests/setup.ts'],
      include: ['tests/**/*.test.{ts,tsx}'],
      exclude: ['tests/e2e/**'],
    },
  };
});
