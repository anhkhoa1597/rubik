# Architecture Upgrade V2 — Task Checklist

## Phase 1: Cleanup, SPA URL Routing, Selector Optimization & Code-Splitting

### Task 1: Remove temporary JSON telemetry export buttons
**Description:** Remove the temporary `JSON` telemetry export button from the topbar connection pill and dropdown, as well as the Smart Cube Tester modal, keeping the topbar minimal like Acubemy while preserving the unit-tested `CubeTelemetryRecorder` module.
**Acceptance criteria:**
- [x] `CubeConnectionPill.tsx` renders no `JSON` button in the header and no "Xuất JSON thông số Cube" dropdown item.
- [x] `SmartCubeTesterModal.tsx` renders no "Xuất JSON Cube" button.
- [x] Zero unused imports or lint warnings; `tests/unit/cube-telemetry.test.ts` remains green.
**Verification:**
- [x] Tests pass: `npx vitest run tests/unit/cube-telemetry.test.ts tests/unit/ui-upgrades.test.ts`
- [x] Lint/Typecheck: `npx tsc -b --noEmit && npx eslint . --max-warnings 0`
**Dependencies:** None
**Files likely touched:**
- `src/components/CubeConnectionPill.tsx`
- `src/components/SmartCubeTesterModal.tsx`
**Estimated scope:** Small (2 files)

---

### Task 2: Implement SPA URL Router synced with `popstate`, `document.title`, subviews, and `[L4]`
**Description:** Add a zero-dependency History API URL router (`src/modules/router/appRouter.ts`) so every route, subview (`history`, `insights`, `algorithms/:subset`, `algorithms/:subset/:caseId?dir=...`, `settings/:section`) reflects in the browser URL, survives `F5`, preserves query flags like `?mockCube=1`, and integrates with browser/mobile Back (`popstate`) and `[L4]` cube back.
**Acceptance criteria:**
- [x] Navigating between Playground, Training, Data Hub, History, Insights, Algorithms subsets/cases, and Settings sections updates the URL path cleanly without reloading the page or dropping BLE.
- [x] Refreshing (`F5`) on `/algorithms/f2l/F2L-21?dir=BL`, `/algorithms/history`, or `/settings/devices` restores the exact screen and open case.
- [x] Browser Back (`popstate`) steps back through routes/subviews/cases cleanly instead of leaving the app, staying consistent with `[L4]`.
**Verification:**
- [x] Tests pass: `npx vitest run tests/unit/app-router.test.ts tests/unit/l4-fixed-back.test.tsx tests/unit/solve-analysis-drawer.test.tsx`
- [x] Build succeeds: `npm run build`
**Dependencies:** None
**Files likely touched:**
- `src/modules/router/appRouter.ts`
- `src/stores/useAppStore.ts`
- `src/App.tsx`
- `src/features/data/DataPage.tsx`
- `src/features/algorithms/AlgorithmsPage.tsx`
- `src/features/settings/SettingsPage.tsx`
- `tests/unit/app-router.test.ts`
**Estimated scope:** Medium (6-7 files)

---

### Task 3: Replace all 9 bare `useAppStore()` calls with targeted selectors (`useShallow`)
**Description:** Convert every whole-store `useAppStore()` destructuring call into targeted `useShallow` / atomic selectors so 5-10Hz GAN i4 `facelets` and `activeSolveMoves` updates never trigger unnecessary re-renders on `App` shell, Navbar, `CubeConnectionPill`, `SessionsSheet`, `HistoryView`, or `DeviceSettings`.
**Acceptance criteria:**
- [x] `grep -rn "useAppStore()" src/` returns 0 matches.
- [x] Unit test confirms updating `facelets` / `activeSolveMoves` does not re-render `CubeConnectionPill` or shell navigation.
- [x] All interactive flows remain 100% unchanged.
**Verification:**
- [x] Tests pass: `npx vitest run`
- [x] Lint/Typecheck: `npx tsc -b --noEmit && npx eslint . --max-warnings 0`
**Dependencies:** Task 1
**Files likely touched:**
- `src/App.tsx`
- `src/components/CubeConnectionPill.tsx`
- `src/components/SyncCubeModal.tsx`
- `src/components/SmartCubeTesterModal.tsx`
- `src/features/playground/PlaygroundPage.tsx`
- `src/features/playground/SessionsSheet.tsx`
- `src/features/training/ActiveDrillView.tsx`
- `src/features/data/HistoryView.tsx`
- `src/features/settings/DeviceSettings.tsx`
- `tests/unit/store-selectors.test.tsx`
**Estimated scope:** Medium (9 files, mechanical refactor)

---

### Task 4: Add `ErrorBoundary`, route/modal `React.lazy` code-splitting, and Vite `manualChunks`
**Description:** Create a fault-isolating `ErrorBoundary` component, lazy-load secondary routes (`TrainingPage`, `DataPage`, `SettingsPage`) and modals (`SmartCubeTesterModal`, `SyncCubeModal`, `SessionsSheet`, `MacPromptModal`) in `App.tsx`, and split vendor chunks in `vite.config.ts` so the initial app bundle drops below 450 KB.
**Acceptance criteria:**
- [x] `dist/assets/index-*.js` is strictly `< 450 KB` (down from 984 KB) with clean vendor/route chunks.
- [x] `ErrorBoundary` catches a throwing child route and displays a Vietnamese recovery UI ("Thử lại") without unmounting the top bar or dropping BLE state.
- [x] Lazy transitions show a subtle dark loading state with zero layout jump.
**Verification:**
- [x] Tests pass: `npx vitest run tests/unit/error-boundary.test.tsx`
- [x] Build succeeds & chunk size checked: `npm run build && ls -lh dist/assets/`
**Dependencies:** Task 2, Task 3
**Files likely touched:**
- `src/components/ErrorBoundary.tsx`
- `src/App.tsx`
- `vite.config.ts`
- `tests/unit/error-boundary.test.tsx`
**Estimated scope:** Medium (4 files)

### Checkpoint 1: After Tasks 1–4
- [x] `npx tsc -b --noEmit && npx eslint . --max-warnings 0 && npx vitest run && npm run build`
- [x] Entry bundle size `< 450 KB` (344.84 KB / 96.48 KB gzip)
- [x] Live browser verification (`1440×900` & `390×844`): no JSON button, URL routing + `F5` + Back button working, 0 console errors

---

## Phase 2: Mobile Reliability, 100% Offline PWA & BLE Recovery

### Task 5: Automatic Screen Wake Lock for Mobile (`useWakeLock`)
**Description:** Prevent mobile screens from dimming/locking and dropping Bluetooth during hands-free GAN i4 sessions by automatically acquiring `navigator.wakeLock` when connected or actively solving/drilling, re-acquiring on `visibilitychange`, and releasing when idle.
**Acceptance criteria:**
- [x] `useWakeLock(enabled)` safely no-ops on browsers without `navigator.wakeLock`.
- [x] Acquires wake lock while GAN i4 is connected or during active solving/inspection/training, re-acquires on tab return, and releases on disconnect/unmount.
**Verification:**
- [x] Tests pass: `npx vitest run tests/unit/wake-lock.test.tsx`
**Dependencies:** Checkpoint 1
**Files likely touched:**
- `src/hooks/useWakeLock.ts`
- `src/App.tsx`
- `tests/unit/wake-lock.test.ts`
**Estimated scope:** Small (3 files)

---

### Task 6: 100% Offline PWA (Service Worker + Local Geist Fonts + App Icons)
**Description:** Configure `vite-plugin-pwa` for full offline asset precaching & SPA `navigateFallback`, self-host `Geist` and `Geist Mono` fonts locally, remove Google Fonts network requests from `index.html`, and add crisp PNG app icons to `public/manifest.webmanifest`.
**Acceptance criteria:**
- [x] `npm run build` outputs `dist/sw.js`, precache manifest covering HTML/JS/CSS/JSON/WASM/woff2, and local icons (`192×192`, `512×512`, `apple-touch-icon`).
- [x] `index.html` makes zero external requests to `fonts.googleapis.com` / `fonts.gstatic.com`.
- [x] Dev server (`vite dev`) keeps Service Worker disabled so HMR stays instant.
**Verification:**
- [x] Build succeeds: `npm run build && ls -la dist/sw.js public/icons/`
- [x] Manual/browser check: 0 external font requests and valid PWA manifest
**Dependencies:** Checkpoint 1
**Files likely touched:**
- `package.json`
- `vite.config.ts`
- `index.html`
- `src/main.tsx`
- `public/manifest.webmanifest`
- `public/icons/icon-192.png`, `public/icons/icon-512.png`, `public/icons/apple-touch-icon.png`
**Estimated scope:** Medium (6 files)

---

### Task 7: Unexpected BLE Disconnect / Cube Sleep Detection & 1-Tap Reconnect
**Description:** Track whether a smart cube disconnection was intentional vs unexpected (sleep/out-of-range), surface a 1-tap Reconnect pill & clear notification in `CubeConnectionPill`, and automatically sync fresh `FACELETS` on reconnect.
**Acceptance criteria:**
- [x] Intentional `disconnectSmartCube()` clears `unexpectedDisconnect`; unexpected `STATUS: disconnected` from client sets `unexpectedDisconnect = true` with `lastConnectedDeviceName`.
- [x] `CubeConnectionPill` displays an unmistakable 1-tap "Kết nối lại" button when unexpectedly disconnected.
- [x] Unit tests verify both intentional and unexpected disconnect transitions.
**Verification:**
- [x] Tests pass: `npx vitest run tests/unit/gan-ble.test.ts tests/unit/ble-reconnect.test.tsx`
**Dependencies:** Checkpoint 1
**Files likely touched:**
- `src/stores/useAppStore.ts`
- `src/components/CubeConnectionPill.tsx`
- `tests/unit/ble-reconnect.test.tsx`
**Estimated scope:** Medium (3 files)

### Checkpoint 2: After Tasks 5–7
- [x] `npx tsc -b --noEmit && npx eslint . --max-warnings 0 && npx vitest run && npm run build`
- [x] Verify PWA Service Worker, local fonts, icons, Wake Lock, and 1-tap BLE reconnect

---

## Phase 3: Modular Architecture & Scale (1,000+ Algs / 5,000+ Solves)

### Task 8: Split `useAppStore.ts` into 4 domain Zustand slices
**Description:** Decompose the 2,222-line `useAppStore.ts` into 4 cleanly scoped slices (`bleSlice`, `playgroundSlice`, `sessionSlice`, `uiSlice`) composed behind the same `useAppStore` export with zero breaking changes.
**Acceptance criteria:**
- [x] Each slice file is cleanly scoped with typed `StateCreator` boundaries (`shared.ts`, `uiSlice.ts`, `bleSlice.ts`, `playgroundSlice.ts`, `sessionSlice.ts`).
- [x] Zero breaking changes to any consumer or existing test suite.
**Verification:**
- [x] Full test suite passes: `npx tsc -b --noEmit && npx eslint . --max-warnings 0 && npx vitest run`
**Dependencies:** Checkpoint 2
**Files likely touched:**
- `src/stores/useAppStore.ts`
- `src/stores/slices/shared.ts`
- `src/stores/slices/bleSlice.ts`
- `src/stores/slices/playgroundSlice.ts`
- `src/stores/slices/sessionSlice.ts`
- `src/stores/slices/uiSlice.ts`
**Estimated scope:** Large (6 files)

---

### Task 9: Extract cohesive sub-components from `PlaygroundPage` & `SolveAnalysisDrawer`
**Description:** Break down `PlaygroundPage.tsx` (2,005 lines) and `SolveAnalysisDrawer.tsx` (1,518 lines) into focused sub-components with zero visual or behavioral changes.
**Acceptance criteria:**
- [x] `PlaygroundPage.tsx` delegates Inspection view, Solving view, Scramble header bar, and Desktop Solve sidebar list to dedicated components.
- [x] `SolveAnalysisDrawer.tsx` delegates Replay card, Reconstruction list, and Step Analysis matrix to dedicated components.
- [x] All existing `data-testid` hooks, responsive classes, and tests remain 100% green.
**Verification:**
- [x] Tests pass: `npx vitest run tests/unit/solve-analysis-drawer.test.tsx tests/unit/timer-start-stop-modes.test.tsx tests/unit/session-clear-incognito.test.tsx`
**Dependencies:** Task 8
**Files likely touched:**
- `src/features/playground/PlaygroundPage.tsx`
- `src/features/playground/InspectionOverlay.tsx`
- `src/features/playground/SolvingOverlay.tsx`
- `src/features/playground/ScrambleHeaderBar.tsx`
- `src/features/playground/SolveSidebarList.tsx`
- `src/features/playground/SolveAnalysisDrawer.tsx`
- `src/features/playground/SolveReplayCard.tsx`
- `src/features/playground/ReconstructionPanel.tsx`
- `src/features/playground/StepAnalysisMatrix.tsx`
- `src/features/playground/solveAnalysisUtils.ts`
- `src/features/playground/solveAnalysisBadges.tsx`
**Estimated scope:** Large (11 files — executed cleanly in 2 sub-steps: Playground then SolveAnalysisDrawer)

---

### Task 10: Virtualize Solve Lists, Cache `DataPage` Hub & Enforce 100-Latest + PB `gyroFrames` Retention
**Description:** Virtualize `SolveSidebarList` and `HistoryView` with `@tanstack/react-virtual` (removing the 120-row cap in `HistoryView`), cache `DataPage` hub counts so returning to Hub avoids re-scanning all subsets, and auto-prune `gyroFrames` beyond the latest 100 solves while permanently preserving Personal Best / milestone solves (Overall & per-session Top 3 Singles, Best Ao5 window, Best Ao12 window) and keeping `moves`/`phases` forever.
**Acceptance criteria:**
- [x] `HistoryView` and `SolveSidebarList` render 1,000+ solves smoothly using `@tanstack/react-virtual` (no `.slice(0, 120)` truncation).
- [x] `DataPage` caches built-in catalog & hub snapshots per DB instance so returning to Hub has instant render and skips unchanged updates.
- [x] Saving solves beyond 100 automatically trims `gyroFrames` on oldest non-PB `solveDetails` while preserving `gyroFrames` for Top 3 Singles / Best Ao5 / Best Ao12 and preserving `moves`, `phases`, and `habitFindings` for every solve.
**Verification:**
- [x] Tests pass: `npx vitest run tests/unit/storage-backup.test.ts tests/unit/scale-performance.test.tsx`
- [x] Full pipeline: `npx tsc -b --noEmit && npx eslint . --max-warnings 0 && npx vitest run && npm run build`
**Dependencies:** Task 9
**Files likely touched:**
- `src/features/playground/SolveSidebarList.tsx`
- `src/features/data/HistoryView.tsx`
- `src/features/data/DataPage.tsx`
- `src/modules/storage-backup/repositories.ts`
- `tests/unit/scale-performance.test.tsx`
**Estimated scope:** Medium (5 files)

### Checkpoint 3: Release Ready (V2 Complete)
- [x] All unit & integration tests pass (`npx vitest run` — 36 files / 159 tests)
- [x] `npx tsc -b --noEmit && npx eslint . --max-warnings 0 && npm run build` green
- [x] Live browser E2E verification on Desktop (`1440×900`) and Mobile (`390×844`) across all routes, deep-links, virtual lists, Wake Lock, and PWA offline manifest (0 console errors, 0 horizontal overflow)
