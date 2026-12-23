# Implementation Plan: Architecture Upgrade V2 (CFOP GAN i4 Trainer)

## Overview
Upgrade the CFOP GAN i4 Trainer from an in-memory state-switched SPA (`984 KB` entry chunk, no URL routing, no Wake Lock or offline Service Worker, monolithic store/page files) into a modular, URL-routed, 100% offline-capable SPA built for zero-drop GAN i4 Web Bluetooth sessions, 120fps mobile responsiveness, 1,000+ CFOP algorithms, and 5,000+ solves.

## Architecture Decisions
1. **SPA with lightweight Client-Side History API Router (not MPA):** Keeps `navigator.bluetooth` GATT connection, `zeroGyro` calibration, `0xD1`/`0xED` packet reconciliation, and the `cubing.js` WASM worker alive across all screens while giving real URLs (`/playground`, `/training`, `/algorithms/:subset/:caseId?dir=...`, `/algorithms/history`, `/algorithms/insights`, `/settings/:section`), `F5` refresh survival, and native browser/mobile Back (`popstate`) unified with the `[L4]` cube back gesture.
2. **Atomic Zustand Selectors + Sliced Store Facade:** Eliminate all 9 bare `useAppStore()` whole-store subscriptions so high-frequency `facelets` / `activeSolveMoves` updates never re-render static shell/navbar/modal trees; split `useAppStore.ts` (2,222 lines) into 4 focused slices (`bleSlice`, `playgroundSlice`, `sessionSlice`, `uiSlice`) behind the existing `useAppStore` facade for 100% backwards compatibility.
3. **Route-Level Code Splitting & Fault Isolation:** Keep `PlaygroundPage` eager for instant first paint; lazy-load `TrainingPage`, `DataPage`, `SettingsPage`, and heavy modals (`SmartCubeTesterModal`, `SyncCubeModal`, `SessionsSheet`, `MacPromptModal`) inside route/modal `ErrorBoundary` wrappers so a crash in any secondary screen never kills the live GAN i4 BLE session.
4. **True 100% Offline PWA & Mobile Wake Lock:** Bundle `Geist` / `Geist Mono` fonts locally via `@fontsource`, generate matching PNG app icons, precache all app/catalog/WASM assets with `vite-plugin-pwa` (production only so dev HMR stays instant), and auto-hold `navigator.wakeLock` during smart cube sessions.
5. **Long-Term Storage & Scroll Scalability:** Virtualize `SolveSidebarList` and `HistoryView` with `@tanstack/react-virtual`, cache `DataPage` hub summary counts, and retain full `gyroFrames` for the latest **100 solves** PLUS protected Personal Best / milestone solves (Overall & per-session Top 3 Singles, Best Ao5 window, Best Ao12 window), while keeping `moves`, `phases`, and `habitFindings` forever (with `Góc cầm CFOP` replay fallback on pruned older solves).
6. **Header Cleanup:** Remove the temporary `JSON` telemetry export button from `CubeConnectionPill.tsx` and `SmartCubeTesterModal.tsx`.

## Task List

### Phase 1: Cleanup, SPA URL Routing, Selector Optimization & Code-Splitting
- [x] Task 1: Remove temporary JSON telemetry export buttons from `CubeConnectionPill` & `SmartCubeTesterModal`
- [x] Task 2: Implement SPA URL Router (`src/modules/router/appRouter.ts`) synced with `popstate`, `document.title`, subviews, and `[L4]` back
- [x] Task 3: Replace all 9 bare `useAppStore()` calls with targeted selectors (`useShallow`)
- [x] Task 4: Add `ErrorBoundary`, route/modal `React.lazy` code-splitting, and Vite `manualChunks`

### Checkpoint 1: Core SPA & Performance
- [x] `tsc`, `eslint --max-warnings 0`, full Vitest suite, and `npm run build` pass
- [x] Entry chunk `dist/assets/index-*.js` reduced from 984 KB to <450 KB (actual: 344.84 KB / 96.48 KB gzip)
- [x] Live browser check confirms clean header (no JSON button), URL updates, `F5` reload on nested paths, and browser Back

### Phase 2: Mobile Reliability, 100% Offline PWA & BLE Recovery
- [x] Task 5: Add automatic Screen Wake Lock hook (`src/hooks/useWakeLock.ts`)
- [x] Task 6: Enable full Offline PWA (`vite-plugin-pwa`, self-hosted `@fontsource/geist` + `@fontsource/geist-mono`, PNG icons)
- [x] Task 7: Distinguish unexpected BLE disconnect / cube sleep and add 1-tap Reconnect UX

### Checkpoint 2: Mobile, Offline & BLE
- [x] `tsc`, `eslint --max-warnings 0`, full Vitest suite, and `npm run build` pass
- [x] `dist/sw.js`, local woff2 fonts, and PNG icons generated cleanly with 0 external font requests

### Phase 3: Modular Architecture & Scale (1,000+ Algs / 5,000+ Solves)
- [x] Task 8: Split `useAppStore.ts` into 4 domain slices (`bleSlice`, `playgroundSlice`, `sessionSlice`, `uiSlice`)
- [x] Task 9: Extract cohesive sub-components from `PlaygroundPage` and `SolveAnalysisDrawer`
- [x] Task 10: Virtualize `SolveSidebarList` & `HistoryView`, cache `DataPage` hub metrics, and enforce 100-latest + PB `gyroFrames` retention

### Checkpoint 3: Release Complete
- [x] Full verification pipeline green (`tsc`, `eslint --max-warnings 0`, all 36 Vitest suites / 159 tests, `npm run build`)
- [x] Live Desktop (`1440×900`) & Mobile (`390×844`) end-to-end verification with 0 console errors & 0 overflow

## Risks & Mitigations
- **Nested SPA URL refresh on static hosts:** `vite-plugin-pwa` `navigateFallback: '/index.html'` handles offline/installed PWA refreshes; add optional static SPA fallback note if deployed on GitHub Pages.
- **Store refactor regressions:** Preserve identical `useAppStore` exports & types and run all 145+ unit tests immediately after Task 8.
- **Dev HMR interference from Service Worker:** Keep `devOptions.enabled = false` in `vite-plugin-pwa`.

Detailed task breakdowns & acceptance criteria live in `tasks/architecture-v2-todo.md`.
