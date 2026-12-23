# Task Checklist: CFOP GAN i4 Trainer

> **Plan:** [tasks/plan.md](./plan.md) · **Spec:** [SPEC.md](../SPEC.md) · **Design System:** [design-system/cfop-trainer/MASTER.md](../design-system/cfop-trainer/MASTER.md)

---

## Phase 1: Project Scaffold & Pure Cube Foundation

## Task 1: Scaffold Vite + React 19 + TS + Tailwind v4 + Design Tokens
**Description:** Initialize the project toolchain (Vite, React 19, strict TypeScript, Tailwind CSS v4, Zustand, Vitest, Testing Library, ESLint) and install core libraries (`gan-web-bluetooth`, `rxjs`, `cubing`, `ts-fsrs`, `dexie`, `lucide-react`, `@tanstack/react-virtual`). Wire up `JetBrains Mono` + `IBM Plex Sans` fonts and dark obsidian + orange/emerald semantic tokens in `src/styles/tokens.css`.
- **Acceptance criteria:**
  - [x] `npm run dev`, `npm run typecheck`, `npm run test`, `npm run lint`, and `npm run build` all execute cleanly with zero errors.
  - [x] Strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`) is enabled in `tsconfig.json`.
  - [x] Semantic dark tokens (`#0D0E11` bg, `#16181D` surface, `#F97316` accent, `#22C55E` optimal, `#EF4444` error) load cleanly.
- **Verification:**
  - [x] Tests pass: `npm run test`
  - [x] Build succeeds: `npm run typecheck && npm run build`
  - [x] Manual check: Blank dark shell renders at `http://localhost:5173`.
- **Dependencies:** None
- **Files likely touched:** `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/styles/tokens.css`, `src/main.tsx`
- **Estimated scope:** Medium (5–6 config/bootstrap files)

## Task 2: Implement `cube-engine` 3x3x3 State Math & 4-Direction Transforms
**Description:** Build the pure TypeScript 3x3x3 cube state engine (54-facelet / CP-CO-EP-EO model), full WCA notation parser/normalizer/inverter (face, wide, slice, rotations), fingertrick trigger chunker (`(R U R' U')` etc.), STM/QTM counter, AUF stripping, and deterministic **4-direction transforms** (`FR/FL/BR/BL` via L↔R & F↔B mirroring; `0°/90°/180°/270°` via `y/y2/y'` conjugation) plus state fingerprinting.
- **Acceptance criteria:**
  - [x] Applying any alg followed by its inverse always returns to solved identity state.
  - [x] Transforming an F2L/AF2L alg to `FR/FL/BR/BL` and an OLL/PLL/ZBLL alg to `0°/90°/180°/270°` produces mathematically valid algorithms solving the exact rotated/mirrored target case.
  - [x] STM excludes whole-cube rotations (`x, y, z`) and counts slice moves (`M, E, S`) as 1 turn; QTM counts half-turns as 2.
- **Verification:**
  - [x] Tests pass: `npx vitest run tests/unit/cube-engine.test.ts`
  - [x] Build succeeds: `npm run typecheck`
- **Dependencies:** Task 1
- **Files likely touched:** `src/modules/cube-engine/state.ts`, `src/modules/cube-engine/alg.ts`, `src/modules/cube-engine/transforms.ts`, `src/modules/cube-engine/index.ts`, `tests/unit/cube-engine.test.ts`
- **Estimated scope:** Medium (5 files)

## Task 3: Implement Scramble Service & Pure CSS 3D Cube + Alg Animator
**Description:** Add client-side random-state 3x3x3 scramble generation backed by `cubing` (with graceful offline deterministic fallback for unit tests) and build the Pure CSS 3D `Cube3D` component (smooth gyro quaternion orientation, crisp sticker palette, customizable top face color, `prefers-reduced-motion` support) plus a step-by-step **Algorithm Playback Animator** (play, pause, step forward/back, speed slider).
- **Acceptance criteria:**
  - [x] Generates valid 18–22 move WCA random-state 3x3x3 scrambles without blocking the main thread.
  - [x] `Cube3D` accurately renders any 54-facelet cube state and smoothly animates move turns + gyro orientation on mobile and desktop.
  - [x] Algorithm Animator steps forward/backward move-by-move with active move token highlighting.
- **Verification:**
  - [x] Tests pass: `npx vitest run tests/unit/scramble.test.ts`
  - [x] Build succeeds: `npm run typecheck && npm run build`
- **Dependencies:** Task 2
- **Files likely touched:** `src/modules/cube-engine/scramble.ts`, `src/modules/cube-engine/Cube3D.tsx`, `src/modules/cube-engine/AlgAnimator.tsx`, `tests/unit/scramble.test.ts`
- **Estimated scope:** Medium (4 files)

### Checkpoint 1: Foundation
- [x] All Phase 1 unit tests pass (`npm run test`)
- [x] Typecheck, lint, and production build pass cleanly
- [x] 3D cube math, 4-direction transforms, and random-state scrambles verified

---

## Phase 2: GAN i4 BLE, 12+1 Gesture Engine & Storage/Backup

## Task 4: Implement `gan-ble` GAN i4 Web Bluetooth Driver & Mock Emitter
**Description:** Wrap `gan-web-bluetooth@3.0.2` in a clean adapter supporting GAN i4 (Gen4/Gen3/Gen2), handling BLE device selection, MAC auto-discovery with a manual MAC fallback callback, gyro quaternion drift zeroing (`resetGyro()`), battery reporting, disconnect recovery, and a `?mockCube=1` deterministic Mock GAN i4 emitter for dev/CI testing.
- **Acceptance criteria:**
  - [x] Exposes a unified `SmartCubeClient` interface emitting normalized `MoveEvent`, `FaceletsEvent`, `GyroEvent`, `BatteryEvent`, and `ConnectionStatus`.
  - [x] Gracefully falls back to requesting MAC from stored devices or UI callback when browser lacks `watchAdvertisements`.
  - [x] Mock emitter injects realistic timestamped quarter-turn sequences and gestures for tests without hardware.
- **Verification:**
  - [x] Tests pass: `npx vitest run tests/unit/gan-ble.test.ts`
  - [x] Build succeeds: `npm run typecheck`
- **Dependencies:** Task 2
- **Files likely touched:** `src/modules/gan-ble/types.ts`, `src/modules/gan-ble/ganClient.ts`, `src/modules/gan-ble/mockClient.ts`, `src/modules/gan-ble/index.ts`, `tests/unit/gan-ble.test.ts`
- **Estimated scope:** Medium (5 files)

## Task 5: Implement `gesture-engine` (12 Context-Aware 4× Gestures + `U8` Abort)
**Description:** Build the pure state-aware gesture detector processing raw quarter-turn streams to recognize all 12 4-turn gestures (`R4, R'4, L4, L'4, U4, U'4, D4, D'4, F4, F'4, B4, B'4`) within configurable window + cooldown, strictly locking all 12 during `PLAYGROUND_SOLVING` while recognizing **`U8` (8 consecutive clockwise `U` turns)** to immediately trigger `PLAYGROUND_ABORT_SOLVE`. Include default context maps and remapping validation.
- **Acceptance criteria:**
  - [x] Every one of the 12 CW/CCW 4× gestures triggers its mapped action for the active context (`playground-idle`, `training-learn`, `training-drill`, `algorithms`).
  - [x] During `playground-solving`, all 12 standard 4× gestures are ignored; `U` × 7 does NOT fire, and `U` × 8 (`U8`) immediately fires `PLAYGROUND_ABORT_SOLVE`.
  - [x] Interleaved moves, expired time windows, and post-trigger cooldown prevent false positives.
- **Verification:**
  - [x] Tests pass: `npx vitest run tests/unit/gesture-engine.test.ts`
  - [x] Build succeeds: `npm run typecheck`
- **Dependencies:** Task 2
- **Files likely touched:** `src/modules/gesture-engine/types.ts`, `src/modules/gesture-engine/defaults.ts`, `src/modules/gesture-engine/detector.ts`, `src/modules/gesture-engine/index.ts`, `tests/unit/gesture-engine.test.ts`
- **Estimated scope:** Medium (5 files)

## Task 6: Implement `storage-backup` Dexie v4 DB & JSON / `CFOP1:...` Backup Codec
**Description:** Define the Dexie v4 IndexedDB schema (`sessions`, `solves`, `solveDetails`, `algPreferences`, `srsCards`, `reviewLogs`, `devices`, `settings`) with typed repository helpers, plus manual Export/Import supporting full `.json` files and compact copy-paste backup codes (`CFOP1:<base64url-deflate>`) with CRC32 integrity verification and Replace/Smart-Merge restore strategies.
- **Acceptance criteria:**
  - [x] All IndexedDB tables persist and query cleanly (using `fake-indexeddb` in unit tests).
  - [x] JSON export/import round-trips 100% of sessions, solves, preferences, stars `*`, custom algs, SRS cards, and gesture maps without data loss.
  - [x] `CFOP1:...` codec compresses, verifies CRC32, rejects corrupted/invalid codes cleanly, and Smart-Merge preserves newer review timestamps.
- **Verification:**
  - [x] Tests pass: `npx vitest run tests/unit/storage-backup.test.ts`
  - [x] Build succeeds: `npm run typecheck`
- **Dependencies:** Task 1
- **Files likely touched:** `src/modules/storage-backup/db.ts`, `src/modules/storage-backup/repositories.ts`, `src/modules/storage-backup/backupCodec.ts`, `src/modules/storage-backup/index.ts`, `tests/unit/storage-backup.test.ts`
- **Estimated scope:** Medium (5 files)

### Checkpoint 2: Hardware, Gestures & Persistence
- [x] All unit tests in Phases 1–2 pass (`npm run test`)
- [x] GAN i4 mock stream → Gesture Engine (`12x` + `U8`) → Dexie storage verified cleanly

---

## Phase 3: 4-Direction CFOP Catalog, Habit-Breaker & Playground

## Task 7: Build `alg-catalog` 4-Direction CFOP Datasets & Loader
**Description:** Assemble and normalize the static CFOP algorithm catalog JSON shards (**F2L 41**, **AF2L ~54**, **OLL 57**, **PLL 21**, **COLL 42**, **WV 27**, **ZBLL 493**) with multi-variant fast-cuber usage % & source provenance, deterministic 4-direction expansion (`FR/FL/BR/BL` and `0°/90°/180°/270°`) with curated back-slot/lefty variants where applicable, state-fingerprint indexing for O(1) case lookup, and Star `*` / custom alg overlay helpers.
- **Acceptance criteria:**
  - [x] Verification script confirms every single preloaded case & all 4 directions have mathematically valid setups and algorithms that solve the target subset state.
  - [x] Fast lookup resolves any 4-direction F2L/AF2L/OLL/PLL/COLL/WV/ZBLL state fingerprint to its exact `directionalId`.
  - [x] Supports adding/editing custom cases & variants and toggling `*` independently per direction (or all 4 at once).
- **Verification:**
  - [x] Tests pass: `npx vitest run tests/unit/alg-catalog.test.ts`
  - [x] Build succeeds: `npm run typecheck`
- **Dependencies:** Task 2, Task 6
- **Files likely touched:** `src/data/cfop/*.json`, `scripts/verify-alg-catalog.ts`, `src/modules/alg-catalog/types.ts`, `src/modules/alg-catalog/catalog.ts`, `tests/unit/alg-catalog.test.ts`
- **Estimated scope:** Medium (catalog engine + modular JSON shards)

## Task 8: Implement `cfop-analyzer` 4-Dir Phase Splitter & Habit-Breaker Engine
**Description:** Build the deterministic CFOP move analyzer that replays a scramble + timestamped move stream to split `Cross`, `F2L-1..4`, `OLL`, `PLL` (or 1-look `ZBLL`), detects the exact case & entry direction (`FR/FL/BR/BL` or `0°/90°/180°/270°` prior to unnecessary rotations), computes recognition pause / execution time / STM / TPS, and runs `evaluateHabitVerdict` to distinguish `matched`, `better_than_saved` (no SRS penalty), and `habit_drift` (auto-queued to SRS).
- **Acceptance criteria:**
  - [x] Accurately splits real CFOP solves under White, Dual-Neutral, and Color-Neutral cross settings.
  - [x] Detects back-slot/angled F2L/AF2L and rotated OLL/PLL cases; catches rotation+old-alg habits when a rotationless directional alg is saved.
  - [x] Rewards shorter/faster improvisations (`better_than_saved`) without triggering SRS, and flags slower/longer old habits (`habit_drift`) with exact move/time deltas.
- **Verification:**
  - [x] Tests pass: `npx vitest run tests/unit/cfop-analyzer.test.ts`
  - [x] Build succeeds: `npm run typecheck`
- **Dependencies:** Task 2, Task 7
- **Files likely touched:** `src/modules/cfop-analyzer/types.ts`, `src/modules/cfop-analyzer/phaseSplitter.ts`, `src/modules/cfop-analyzer/habitBreaker.ts`, `src/modules/cfop-analyzer/index.ts`, `tests/unit/cfop-analyzer.test.ts`
- **Estimated scope:** Medium (5 files)

## Task 9: Build Mobile-First App Shell & Playground View (`/playground`)
**Description:** Build the responsive App Shell (opening directly on `/playground`, mobile 4-tab bottom bar with safe-area padding & ≥44px targets, desktop top bar), GAN i4 Connect pill + MAC fallback modal, Playground Timer state machine (GAN i4 auto-start/stop, Spacebar/touch hold, 15s inspection + Web Audio cues, scramble token progress highlighting, **`U8` active-timer abort**, immersive mode), Session switcher, Solve History list, `NOW`/`BEST` stats (`single`, `ao5`–`ao1000`) + SVG trend sparkline, and collapsible Gesture HUD strip.
- **Acceptance criteria:**
  - [x] App launches straight into `/playground` with zero landing page and zero horizontal scroll at `390×844` and `1440×900`.
  - [x] Spacebar/touch timing and Mock GAN i4 auto-timing record solves to Dexie and immediately update `NOW`/`BEST` stats and sparkline.
  - [x] Performing `U8` during an active solve aborts the timer immediately and displays a clear toast cue; all 12 idle gestures trigger correctly.
- **Verification:**
  - [x] Tests pass: `npm run test`
  - [x] Build succeeds: `npm run typecheck && npm run build`
  - [x] Manual check: Test mobile (`390×844`) & desktop (`1440×900`) Playground with `?mockCube=1`.
- **Dependencies:** Task 3, Task 4, Task 5, Task 6
- **Files likely touched:** `src/App.tsx`, `src/features/playground/PlaygroundPage.tsx`, `src/features/playground/usePlaygroundStore.ts`, `src/features/playground/StatsPanel.tsx`, `src/components/GestureHud.tsx`
- **Estimated scope:** Medium (5 files)

## Task 10: Build Post-Solve Habit-Breaker Banner & CFOP Solve Analysis Drawer
**Description:** Connect `cfop-analyzer` to Playground solve completion: persist move traces and phase/habit findings to Dexie `solveDetails`, auto-push `habit_drift` cases to `srsCards`, display an immediate non-intrusive Post-Solve Habit Banner on Playground (with 1-tap / `B'4` jump to drill flagged cases and `F4` to open full analysis), and build the Solve Detail & CFOP Move Analysis Drawer (per-phase timeline bar, case + direction badge, saved vs actual moves comparison, `+2` / `DNF` / Delete / Use Scramble actions).
- **Acceptance criteria:**
  - [x] Completing a GAN i4 solve automatically splits phases, compares against saved/starred 4-direction algs, and updates `srsCards` for any `habit_drift` case.
  - [x] `better_than_saved` improvisations show a positive emerald badge and do NOT enter the Habit Queue.
  - [x] Clicking any solve (or `F4`) opens the clean mobile bottom-sheet / desktop drawer showing full CFOP phase breakdown and move comparison.
- **Verification:**
  - [x] Tests pass: `npx vitest run tests/integration/playground-habit-loop.test.ts`
  - [x] Build succeeds: `npm run typecheck && npm run build`
- **Dependencies:** Task 8, Task 9
- **Files likely touched:** `src/features/playground/HabitBanner.tsx`, `src/features/playground/SolveAnalysisDrawer.tsx`, `src/features/playground/PlaygroundPage.tsx`, `tests/integration/playground-habit-loop.test.ts`
- **Estimated scope:** Medium (4 files)

### Checkpoint 3: Playground & Habit-Breaker End-to-End
- [x] All unit + Playground Habit-Breaker integration tests pass
- [x] `npm run typecheck && npm run lint && npm run build` pass cleanly
- [x] Mobile & desktop Playground UX verified with Mock GAN i4

---

## Phase 4: Redesigned 4-Direction Training + FSRS & Algorithm Browser

## Task 11: Implement `srs-training` Core Engine (Setup Recovery + 3-Stage + FSRS)
**Description:** Build the pure Training & SRS controller: 4-direction deck generator (combining Due SRS, Habit Queue from Playground, Starred `*`, and subset×direction filters), guided GAN i4 setup tracker with **live 1–2 move wrong-turn auto-recovery**, 3-stage mastery state machine (**Learn → Fade → Blind Drill** with random AUF, Strict Alg vs State-Only verification, recognition vs execution split timing), and `ts-fsrs@6.0.1` auto-grader + manual `B4`/`B'4` override.
- **Acceptance criteria:**
  - [x] Wrong turn during GAN i4 setup dynamically prepends the exact recovery inverse move and resumes cleanly once corrected.
  - [x] Learn → Fade → Blind Drill promotions and `ts-fsrs` ratings (`Again/Hard/Good/Easy`) compute deterministically from recognition latency, execution speed, hints, and mistakes.
  - [x] Strict Alg Mode catches old-habit fallbacks during Blind Drill and grades them `Again`.
- **Verification:**
  - [x] Tests pass: `npx vitest run tests/unit/srs-training.test.ts`
  - [x] Build succeeds: `npm run typecheck`
- **Dependencies:** Task 2, Task 6, Task 7
- **Files likely touched:** `src/modules/srs-training/types.ts`, `src/modules/srs-training/setupTracker.ts`, `src/modules/srs-training/fsrsGrader.ts`, `src/modules/srs-training/sessionEngine.ts`, `tests/unit/srs-training.test.ts`
- **Estimated scope:** Medium (5 files)

## Task 12: Build Redesigned Hands-Free Training View (`/training`)
**Description:** Build the mobile-first Training UI wired to `srs-training`, `gan-ble`, and `gesture-engine`: 1-tap Deck Launcher (highlighting *Habit Queue*, *Due SRS*, *Starred `*`*, and 4-direction subset chips), Active Session Workspace (live 3D cube + setup progress/recovery bar, trigger-chunked Learn card, Fade hesitation timer, clean Blind Drill card with Recognition/Execution split pill & FSRS next-interval badge), and full 12-gesture hands-free control (`R4` Next, `R'4` Repeat, `F4` Hint, `F'4` Star `*`, `L4` Learn↔Drill, `B4`/`B'4` FSRS override).
- **Acceptance criteria:**
  - [x] User can launch a Habit-Queue or Starred `*` 4-direction drill in ≤ 2 taps and complete multiple reps entirely hands-free using GAN i4 moves + gestures.
  - [x] Displays clear directional badge (`BL`, `FL`, `180°`, etc.), recognition vs execution split, and updated FSRS next-review interval after every rep.
  - [x] Fits cleanly on a `390×844` phone screen without scrolling during active drilling.
- **Verification:**
  - [x] Tests pass: `npx vitest run tests/integration/training-handsfree.test.ts`
  - [x] Build succeeds: `npm run typecheck && npm run build`
- **Dependencies:** Task 9, Task 11
- **Files likely touched:** `src/features/training/TrainingPage.tsx`, `src/features/training/DeckSelector.tsx`, `src/features/training/ActiveDrillView.tsx`, `src/features/training/useTrainingStore.ts`, `tests/integration/training-handsfree.test.ts`
- **Estimated scope:** Medium (5 files)

## Task 13: Build Virtualized 4-Direction Algorithms Library View (`/algorithms`)
**Description:** Build the high-performance CFOP Algorithm Browser using `@tanstack/react-virtual`: subset tabs (`F2L`, `AF2L`, `OLL`, `PLL`, `COLL`, `WV`, `ZBLL`, `Custom`), search + filter chips (`Starred *`, `Habit Flagged`, `Due SRS`, `Mastered`), inline **4-Direction Switcher** (`FR | FL | BR | BL` / `0° | 90° | 180° | 270°`) on case detail, multi-variant list sorted by fast-cuber usage % + STM/QTM + provenance pill, 1-tap Star `*` (single angle or all 4), custom alg/case editor + JSON/text bulk import, and embedded `AlgAnimator` 3D step-by-step playback.
- **Acceptance criteria:**
  - [x] Scrolls and filters smoothly across all 735+ base cases (>2,900 directional slots) on mobile without frame drops.
  - [x] Selecting a preferred variant or toggling `*` on any of the 4 directions persists immediately to Dexie and updates Playground Habit-Breaker & Training decks.
  - [x] Embedded 3D `AlgAnimator` plays, pauses, and steps through any selected variant for any of the 4 directions.
- **Verification:**
  - [x] Tests pass: `npm run test`
  - [x] Build succeeds: `npm run typecheck && npm run build`
- **Dependencies:** Task 3, Task 7, Task 9
- **Files likely touched:** `src/features/algorithms/AlgorithmsPage.tsx`, `src/features/algorithms/CaseDetailSheet.tsx`, `src/features/algorithms/CustomAlgModal.tsx`, `src/features/algorithms/CaseSvgPreview.tsx`
- **Estimated scope:** Medium (4 files)

### Checkpoint 4: Full Training & 4-Direction 1,000-Alg Workflow
- [x] End-to-end Playground (habit drift) → Algorithms (pick variant / star `*` on `BL` angle) → Training (drill hands-free) → FSRS persisted verified cleanly
- [x] All unit & integration tests pass

---

## Phase 5: Settings, Remapper, Backup UI & Final Verification

## Task 14: Build Settings, 12-Gesture Remapper & Backup/Restore View (`/settings`)
**Description:** Build the minimalist Settings page covering: GAN i4 saved devices & manual MAC editor, visual **12-Gesture Context Remapper** (Playground vs Training + gesture time window & HUD toggle + `U8` Cancel vs DNF option), Habit-Breaker thresholds (`STM delta`, `% slower`), Cross color mode (`White` / `Dual` / `Color-Neutral`), audio cues & timer hold duration, and the **Backup & Restore panel** (1-click `.json` Export/Import + Copy/Paste `CFOP1:...` Backup Code with Replace/Smart-Merge preview).
- **Acceptance criteria:**
  - [x] Remapping any of the 12 gestures persists to Dexie and immediately takes effect in Playground/Training.
  - [x] Exporting a `CFOP1:...` Backup Code and restoring it into a cleared database recovers all starred `*` 4-direction algs, custom algs, SRS cards, and settings identically.
  - [x] Invalid/corrupted backup files or codes show clear inline validation errors without modifying existing data.
- **Verification:**
  - [x] Tests pass: `npm run test` (`tests/unit/settings-backup-ui.test.tsx` + `tests/unit/storage-backup.test.ts`)
  - [x] Build succeeds: `npm run typecheck && npm run build`
- **Dependencies:** Task 6, Task 9
- **Files likely touched:** `src/features/settings/SettingsPage.tsx`, `src/features/settings/GestureRemapper.tsx`, `src/features/settings/BackupRestorePanel.tsx`, `src/features/settings/DeviceSettings.tsx`
- **Estimated scope:** Medium (4 files)

## Task 15: Live Mobile/Desktop E2E Verification & UI/UX Pro Max Polish Pass
**Description:** Run end-to-end verification in a live browser across mobile (`390×844`) and desktop (`1440×900`) viewports using `?mockCube=1` (Playground solve + `U8` abort + Habit-Breaker trigger → Training hands-free drill with setup wrong-turn recovery & FSRS grading → Algorithms 4-direction star `*` & 3D animation → Settings remap & `CFOP1` Backup Code), and audit against the `ui-ux-pro-max` pre-delivery checklist (WCAG 4.5:1 contrast, ≥44×44px touch targets, zero horizontal overflow, zero emoji icons, `:focus-visible`, `prefers-reduced-motion`, clean offline PWA manifest).
- **Acceptance criteria:**
  - [x] Live browser E2E checks pass on both mobile (`390×844`) and desktop (`1440×900`) with 0 console/page/network errors and 0 horizontal overflow across all 4 tabs.
  - [x] All interactive controls meet ≥44×44px touch target sizing on mobile and visible `:focus-visible` keyboard states on desktop.
  - [x] Production build (`npm run build`) generates clean static assets + `public/manifest.webmanifest` ready for local or HTTPS hosting.
- **Verification:**
  - [x] Tests pass: `npm run test` (49/49 tests across 11 suites) + live Chromium verification (`1440×900` & `390×844`)
  - [x] Build succeeds: `npm run typecheck && npm run lint && npm run build`
- **Dependencies:** Task 10, Task 12, Task 13, Task 14
- **Files likely touched:** `public/manifest.webmanifest`, `src/styles/tokens.css`, responsive/a11y polish in `src/App.tsx`, `src/components/GestureHud.tsx`, `src/features/*`
- **Estimated scope:** Medium (3–5 files)

### Checkpoint 5: Release Ready
- [x] All unit, integration, and live Mobile/Desktop browser E2E checks pass
- [x] Clean `npm run typecheck && npm run lint && npm run build`
- [x] Ready for live GAN i4 testing on user's phone & laptop
