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
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('/scheduler/')) {
              return 'vendor-react';
            }
            if (id.includes('/dexie/')) {
              return 'vendor-dexie';
            }
            if (id.includes('/gan-web-bluetooth/') || id.includes('/rxjs/') || id.includes('/aes-js/')) {
              return 'vendor-ble';
            }
            if (id.includes('/lucide-react/')) {
              return 'vendor-icons';
            }
            if (id.includes('/ts-fsrs/') || id.includes('/zustand/') || id.includes('/@tanstack/')) {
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
