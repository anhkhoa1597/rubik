# Spec: CFOP GAN i4 Trainer (Personal Modded Acubemy Playground)

- **Intent Reference:** [docs/intent/cfop-gan-i4-trainer.md](./docs/intent/cfop-gan-i4-trainer.md)
- **Design System Reference:** [design-system/cfop-trainer/MASTER.md](./design-system/cfop-trainer/MASTER.md) & [tokens.css](./design-system/cfop-trainer/tokens.css)
- **REA Reference Baseline:** `https://acubemy.com/playground` (Evidence IDs: `ev_4368c6a0...`, `ev_738a8c9c...`, `ev_929f4916...`, `ev_dcbae31b...`)

---

## Assumptions I'm Making (Please Review & Correct Now)

1. **Pure Static Web SPA (Vite + React + TypeScript):** No backend server, no SSR, deployable anywhere (GitHub Pages / Cloudflare Pages / local Vite dev server over HTTPS/localhost — note that Web Bluetooth requires HTTPS or `localhost`).
2. **Primary Smart Cube Hardware:** Exclusively tuned for **GAN i4** (and compatible GAN Gen2/Gen3/Gen4 models via `gan-web-bluetooth@3.0.2`). Manual MAC address input dialog is included as a fallback when mobile browsers (e.g., iOS Bluefy or desktop Chrome without experimental flags) cannot auto-read the BLE advertisement MAC.
3. **4-Direction CFOP ~1,000+ Algorithm Catalog Sourcing:** Preloaded JSON bundles covering **F2L (41)**, **AF2L (Advanced F2L ~54)**, **OLL (57)**, **PLL (21)**, **COLL (42)**, **WV (27)**, **ZBLL (493)**, plus unlimited **Custom Algorithms** — with **full 4-direction support across every set** (`FR / FL / BR / BL` slots for F2L & AF2L; `0° / 90° / 180° / 270°` horizontal angles for OLL, PLL, COLL, WV, ZBLL), combining curated angle-specific fingertrick algs with automatic mirror/conjugate transforms (`y`, `y2`, `y'`, L↔R, F↔B). Community/fast-cuber **usage %** per variant is sourced from public speedcubing datasets (e.g., SpeedCubeDB / AlgDB vote shares) and transparently labeled with provenance (`"SpeedCubeDB %"` / `"Community Rank"` / `"Auto-4Dir"` / `"Custom"`).
4. **Habit-Breaker Baseline:** When a case has never been drilled yet, the Playground CFOP Analyzer compares your real-solve STM against the saved algorithm's STM (`actualSTM > targetSTM + 1`) and a default TPS target (e.g. `4.0 TPS`, configurable in Settings). Once you drill the case at least 3 times, your own rolling median execution time becomes the personal baseline!
5. **Cross Color Default:** Defaults to **White bottom (Yellow top)** for CFOP detection, with a Settings toggle for **Dual-Neutral (White/Yellow)** or **Full Color-Neutral (all 6 faces)**.
6. **Data Portability:** Backup Code (`CFOP1:...`) uses browser-native `CompressionStream('deflate-raw')` + Base64url + SHA/CRC checksum for compact copy-paste between phone & laptop; JSON file export/import handles arbitrarily large solve histories (10,000+ solves) cleanly.

---

## Phase 0: Capability Map (Module Boundaries & Build Order)

| Module ID | Responsibility | Depends On |
|---|---|---|
| `cube-engine` | 3x3x3 state math (facelets/CO/CP/EO/EP), Alg parser/inverter/trigger-chunker, STM/QTM metrics, AUF & rotation canonicalization, Kociemba random-state scramble worker (`cubing`), CSS 3D cube + step-by-step alg animator | — |
| `gan-ble` | GAN i4 Web Bluetooth driver (`gan-web-bluetooth`), MAC auto-discovery & manual fallback, gyro quaternion normalization & drift reset, connection lifecycle, dev/test Mock GAN i4 emitter | `cube-engine` |
| `gesture-engine` | Rolling move-buffer detector for 12 context-aware 4× gestures (`R/L/U/D/B/F` CW & CCW) + active-timer emergency abort **`U8`**, context lock rules, customizable action mapping | `cube-engine` |
| `alg-catalog` | ~1,000 CFOP case repository (F2L, OLL, PLL, COLL, WV, ZBLL, VLS/OLLCP, Custom), multi-variant popularity % & move counts, Star `*` bookmarks, preferred alg overrides, fast filtered search | `cube-engine` |
| `storage-backup` | Dexie v4 IndexedDB persistence (sessions, solves, move traces, alg overrides, custom algs, FSRS cards, review logs, settings, gesture map) + JSON File & Compact Backup Code (`CFOP1:...`) export/import | `alg-catalog` |
| `cfop-analyzer` | Deterministic CFOP phase splitter (`Cross`, `F2L 1–4`, `OLL`, `PLL` / `1-Look ZBLL`), rotation/AUF-invariant case detector, **Habit-Breaker Comparator** (real execution vs saved alg → optimal vs habit drift → SRS queue trigger) | `cube-engine`, `alg-catalog` |
| `srs-training` | Redesigned Training Engine: fast deck selector, guided GAN i4 setup with 1–2 move auto-recovery, 3-stage pipeline (**Learn → Fade → Blind Drill** with random AUF), recognition vs execution split timing, `ts-fsrs` auto-grader | `cube-engine`, `alg-catalog`, `storage-backup` |
| `app-ui` | Mobile-first App Shell (starts directly at `/playground`), 4 views (`Playground`, `Training`, `Algorithms`, `Settings/Backup`), 12-gesture HUD cheat-sheet, immersive timer mode, Solve Analysis drawer, 3D Alg Animator | `gan-ble`, `gesture-engine`, `cfop-analyzer`, `srs-training`, `storage-backup` |

**Build Order (Acyclic DAG):**
`cube-engine` → (`gan-ble`, `gesture-engine`, `alg-catalog`) → `storage-backup` → (`cfop-analyzer`, `srs-training`) → `app-ui`

---

## 1. Objective

Build a minimalist, distraction-free, offline-first **CFOP Smart Cube Trainer** tailored for the **GAN i4**, opening directly into **Playground** and structured around four tightly integrated capabilities:

1. **Playground (Timer + Live GAN i4 Sync):** Random-state 3x3x3 scrambles, live move tracking & scramble progress highlight, automatic start/stop with GAN i4 (plus Spacebar/touch fallback), optional 15s inspection with audio cues, sessions, tabular `NOW`/`BEST` stats (`single`, `ao5`, `ao12`, `ao50`, `ao100`, `ao1000`), trend sparkline, immersive timing mode, and **`U8` active-timer emergency abort**.
2. **CFOP Move Analysis & Habit-Breaker Loop:** Immediately after every GAN i4 solve, split moves into `Cross`, `F2L-1..4`, `OLL`, `PLL` (or `ZBLL`), calculate per-phase time/STM/TPS/pauses, detect exact cases, and compare against your saved/starred algorithm. Alert and automatically queue into SRS review **only** when old-habit execution is slower or uses more moves — never penalize smarter/faster improvisations.
3. **CFOP Algorithm Library (~1,000 Cases):** Complete CFOP coverage (`F2L`, `OLL`, `PLL`, `COLL`, `WV`, `ZBLL`, `OLLCP/VLS`, plus custom sets). Every case shows multiple variants sorted by **usage % among fast cubers**, STM/QTM count, trigger grouping, 1-tap Star `*` bookmarking, preferred alg selection/editing, and interactive 3D step-by-step animation playback.
4. **Redesigned Hands-Free Training (Learn + Drill + FSRS):** Built specifically to master up to 1,000 algorithms without touching your screen:
   - Instant deck creation from *Due SRS*, *Habit-Flagged from Playground*, *Starred `*`*, or any subset.
   - Guided GAN i4 cube setup with live shortest-path recovery on wrong turns.
   - 3-stage mastery progression (**Learn → Fade → Blind Drill** with randomized AUF).
   - Automatic **FSRS** (`ts-fsrs`) scheduling driven by recognition latency, execution speed, and accuracy.
   - Full hands-free control via **12 context-aware 4× cube gestures** (`R/L/U/D/B/F` CW & CCW).

---

## 2. Tech Stack

| Layer | Choice | Version | Rationale |
|---|---|---|---|
| Build & Runtime | Vite + TypeScript | Vite `^6`, TS `^5.7` | Instant HMR, static bundle deployable anywhere, zero server |
| UI Framework | React | `^19` | Ecosystem compatibility, concurrent rendering for 1,000-alg virtualized lists |
| Styling | Tailwind CSS + Lucide React | TW `^4`, Lucide | Minimalist Swiss dark UI matching `MASTER.md`, SVG icons only (no emojis) |
| State | Zustand | `^5` | Lightweight, zero-boilerplate reactive stores for live BLE/timer/training state |
| Smart Cube BLE | `gan-web-bluetooth` + `rxjs` | `3.0.2` | Proven MIT driver supporting GAN Gen2/Gen3/Gen4 (including GAN i4) + gyro + AES |
| Scramble & Cube Math | `cubing` (or local Kociemba worker) | `0.66.1` | Official WCA random-state 3x3x3 scrambles in Web Worker (same engine as Acubemy) |
| Spaced Repetition | `ts-fsrs` | `6.0.1` | Modern FSRS-5/6 algorithm (more accurate than SM-2 for scaling to 1,000 items) |
| Offline Persistence | `dexie` | `4.4.7` | IndexedDB wrapper (same pattern as Acubemy's offline store) |
| 3D Rendering | Pure CSS 3D (default) + optional Three.js WebGL | Three `^0.175` (lazy-loaded) | Fast, zero-jank mobile rendering by default; crisp animated step playback |
| Virtualized Lists | `@tanstack/react-virtual` | `^3` | Smooth 60fps scrolling on mobile for ~1,000 CFOP algorithm cards |
| Testing | Vitest + Testing Library + Playwright | Vitest `^3` | Fast pure-logic unit tests + real browser mobile/desktop verification |

---

## 3. Commands

```bash
# Development server (localhost supports Web Bluetooth natively)
npm run dev

# Type checking
npm run typecheck    # tsc --noEmit

# Unit & integration tests
npm run test         # vitest run
npm run test:watch   # vitest
npm run test:cov     # vitest run --coverage

# Linting
npm run lint         # eslint . --max-warnings 0

# Production build & local preview
npm run build        # tsc -b && vite build
npm run preview      # vite preview --host
```

---

## 4. Project Structure

```text
├── docs/
│   └── intent/cfop-gan-i4-trainer.md      # Confirmed Statement of Intent
├── design-system/
│   └── cfop-trainer/                      # UI/UX Pro Max MASTER.md, tokens.json, tokens.css
├── SPEC.md                                # This specification
├── tasks/
│   ├── plan.md                            # Phase 2 implementation plan (after Spec approval)
│   └── todo.md                            # Phase 3 task checklist (after Spec approval)
├── scripts/
│   └── build-alg-catalog.ts               # Deterministic script to verify & normalize CFOP JSON datasets
├── src/
│   ├── main.tsx                           # Entrypoint (opens directly on /playground)
│   ├── App.tsx                            # Minimalist mobile-first App Shell & client router
│   ├── styles/
│   │   └── tokens.css                     # Semantic design tokens (dark obsidian + orange/emerald)
│   ├── modules/
│   │   ├── cube-engine/                   # Pure 3x3x3 state, alg parser, triggers, AUF, scramble worker, 3D cube
│   │   ├── gan-ble/                       # GAN i4 Web Bluetooth wrapper, MAC fallback, gyro, mock emitter
│   │   ├── gesture-engine/                # 12x 4-turn gesture detector + U8 abort + context map
│   │   ├── alg-catalog/                   # ~1,000 CFOP catalog loader, variant %, star *, custom CRUD
│   │   ├── storage-backup/                # Dexie IndexedDB schema + JSON file & CFOP1 backup codec
│   │   ├── cfop-analyzer/                 # CFOP phase splitter, case detector, Habit-Breaker engine
│   │   └── srs-training/                  # Learn/Fade/Blind Drill loop, setup recovery, FSRS auto-grader
│   ├── features/
│   │   ├── playground/                    # Playground page, timer, solve list, stats, analysis drawer
│   │   ├── training/                      # Deck selector, active Learn/Drill screen, SRS summary
│   │   ├── algorithms/                    # Virtualized ~1,000-case browser, detail modal, 3D animator
│   │   └── settings/                      # GAN i4 devices, 12-gesture remapper, preferences, backup/restore
│   └── data/
│       └── cfop/                          # Normalized static JSON shards (f2l, oll, pll, coll, wv, zbll, extra)
└── tests/
    ├── unit/                              # Pure tests for cube-engine, gestures, cfop-analyzer, srs, backup
    ├── integration/                       # Mock GAN i4 end-to-end solve & training flows
    └── e2e/                               # Playwright mobile (390x844) & desktop (1440x900) smoke tests
```

---

## 5. Detailed Subsystem Contracts

### 5.1 Design System & Mobile-First UX (`ui-ux-pro-max` + Acubemy Heritage)
- **Visual Direction:** Minimalist Swiss Dark Mode (`MASTER.md`), fusing Acubemy's distraction-free obsidian canvas (`#0D0E11`, surface `#16181D`, hairline border `#272A34`) with crisp warm orange primary accent (`#F97316` for `PB`, active case, star `*`, action cues), emerald (`#22C55E` for optimal/ready/correct move), and red (`#EF4444` for wrong move / habit drift / `U8` abort).
- **Typography:** `JetBrains Mono` for scrambles, algorithms, timers, and `tabular-nums` stat tables; `IBM Plex Sans` for UI labels and Vietnamese copy.
- **Mobile-First Layout (Primary Target: Phone `375px–430px` + Laptop `1024px–1440px`):**
  - **Mobile:** Fixed bottom tab bar with **4 concise items** (`Playground`, `Training`, `Algs`, `Settings`) respecting `env(safe-area-inset-bottom)`, minimum touch targets `44×44px`, compact top strip (`GAN i4` battery/connect pill + session/deck selector). On Playground mobile, scramble + 3D cube + large timer fit in a single viewport without scrolling; solve history & stats sit in a smooth bottom sheet / collapsible strip.
  - **Desktop:** Clean top header (`Playground`, `Training`, `Algorithms`, `Settings`, `Connect GAN i4`) + 3-column Acubemy-style Playground workspace (Left: Session & Solves, Center: Scramble + 3D Cube + Timer, Right: Stats & Trend).
  - **Immersive Mode:** Header/bottom-nav smoothly fade out while a Playground solve is actively running (`SOLVING` state).
  - **Accessibility:** Contrast ≥ 4.5:1, visible keyboard focus rings, `prefers-reduced-motion` support, zero emojis (Lucide SVG icons only).

### 5.2 GAN i4 BLE Driver (`gan-ble`)
- Wraps `gan-web-bluetooth@3.0.2` (`connectGanCube`) supporting GAN Gen2/Gen3/Gen4 (including **GAN 356 i4**).
- **MAC Address Handling:** Attempts automatic MAC discovery via `watchAdvertisements`; if unsupported by the browser (common on mobile iOS Bluefy or Chrome without flag), prompts once with a clean MAC input modal and caches the device MAC in IndexedDB (`devices` table) for 1-tap reconnects!
- **Event Normalization:** Converts raw BLE events into typed internal events:
  - `MoveEvent { move: QuarterMove; face: Face; direction: 1 | -1; cubeTimestampMs: number; hostTimestampMs: number }`
  - `FaceletsEvent { facelets: string }` (syncs physical state & detects solved state)
  - `GyroEvent { quaternion: [number, number, number, number] }` (with drift zeroing on `U4` and start of scramble)
  - `BatteryEvent { level: number }`
- **Dev/Test Mock Driver:** Hidden behind `?mockCube=1` (dev/test only) so every unit/E2E test and desktop preview can deterministically inject moves, solves, and gestures (`R4`, `U8`, etc.) without physical hardware.

### 5.3 Hands-Free Gesture Engine (`gesture-engine`)
- **12 Context-Aware 4× Gestures:**
  - Faces: `R, L, U, D, F, B` × Directions: Clockwise (`R4`) and Counter-Clockwise (`R'4`) = **12 distinct gestures**.
  - **Detection Rule:** 4 consecutive identical quarter-turns (`face` + `direction` equal, zero other moves in between) completed within `windowMs` (default `1800ms`, configurable `1000–3000ms`), followed by a brief cooldown (`500ms`) so a fast 5th turn does not double-fire.
  - Note: Physically, 4 quarter-turns return the cube to its exact prior state (identity `X^4 = I`), so triggering a gesture NEVER scrambles your cube!
- **Active-Timer Emergency Abort (`U8`):**
  - While Playground timer state is `SOLVING`, all 12 standard 4× gestures are **LOCKED** (preventing accidental triggers when doing `U` turns during PLL/AUF recognition).
  - **Exception:** **8 consecutive clockwise `U` quarter-turns (`U8`)** within `3000ms` immediately triggers `PLAYGROUND_ABORT_SOLVE`: stops the timer, discards or marks the attempt as cancelled (configurable: default *Cancel without saving*), plays a distinct abort cue, and returns to `IDLE` ready for the next scramble! (Because `U^8 = I`, the cube state is unaffected by the gesture itself.)
- **Default Context Mapping (All Remappable in Settings):**

| Gesture | Playground (`IDLE` / `SCRAMBLING`) | Training (`LEARN` / `DRILL`) |
|---|---|---|
| `U4` | Reset Gyro Orientation | Reset Gyro Orientation |
| `U'4` | Next Scramble | Start / Pause Session |
| `D4` | Reset Virtual Cube to Solved / Scrambled | Reset Cube State / Re-sync |
| `D'4` | Delete / Undo Last Solve | Mark Attempt Invalid / Retry Setup |
| `R4` | Toggle +2 on Last Solve | Next Case |
| `R'4` | Toggle DNF on Last Solve | Repeat Same Case |
| `F4` | Open Last Solve Analysis Drawer | Toggle Alg Hint / Trigger Overlay |
| `F'4` | Star `*` Flagged Habit Case from Last Solve | Toggle Star `*` on Current Case |
| `L4` | Switch View → Training | Switch Mode: Learn ↔ Drill |
| `L'4` | Switch View → Algorithms | Switch View → Playground |
| `B4` | Toggle 15s Inspection | SRS Override: Mark Easy / Mastered |
| `B'4` | Start Quick Habit-Review Drill | SRS Override: Mark Again (Hard) |
| **`U8` (only in `SOLVING`)** | **Abort / Cancel Running Timer** | *(N/A)* |

- Includes a subtle, collapsible **Gesture HUD Strip** at the top/bottom showing active gestures for the current screen, plus toast feedback whenever a gesture fires (`"F4 → Đã hiện công thức"`).

### 5.4 4-Direction CFOP Algorithm Catalog (~1,000+ Cases) (`alg-catalog`)
- **Preloaded Subsets (CFOP Only — All Supporting 4 Directions):**
  - **F2L (41 base × 4 slots `FR/FL/BR/BL` = 164 directional cases)**
  - **AF2L — Advanced F2L (~54 base × 4 slots `FR/FL/BR/BL` = ~216 directional cases):** keyhole, empty-slot, wrong-slot, pseudoslotting & awkward-angle inserts.
  - **OLL (57 base × 4 angles `0°/90°/180°/270°` = 228 directional cases)**
  - **PLL (21 base × 4 angles `0°/90°/180°/270°` = 84 directional cases):** supports 2-sided recognition + rotationless / alternate-angle execution algs.
  - **COLL (42 base × 4 angles)**, **WV — Winter Variation (27 base × 4 angles)**, **ZBLL (493 base × 4 angles)** + **Custom Sets** (unlimited user-created cases/angles + JSON/text import).
- **How 4-Direction Works Cleanly Without Bloating UI:**
  - Cases are browsed by base case (e.g. `F2L 27`, `AF2L 12`, `OLL 33`, `PLL T-Perm`) with an inline **4-Direction Switcher** (`FR | FL | BR | BL` for F2L/AF2L; `0° | 90° | 180° | 270°` for Last Layer).
  - Every `(caseId, direction)` pair has its own **independent** `starred` (`*`), `selectedVariantId`, `customVariants`, and **FSRS card** (`directionalId = "${caseId}::${direction}"`).
  - Curated angle-specific algs are shown with their fast-cuber usage %; angles without a curated override automatically generate mathematically equivalent mirrored/rotated variants (`L↔R`, `F↔B`, `y/y2/y'`) labeled `Auto-4Dir` and can be customized anytime.
- **Data Model (`AlgCase`, `DirectionId`, `AlgVariant`):**
  ```typescript
  export type CfopSubset = 'F2L' | 'AF2L' | 'OLL' | 'PLL' | 'COLL' | 'WV' | 'ZBLL' | 'CUSTOM';
  export type SlotDirection = 'FR' | 'FL' | 'BR' | 'BL';
  export type AngleDirection = '0' | '90' | '180' | '270';
  export type DirectionId = SlotDirection | AngleDirection;

  export interface AlgVariant {
    id: string;
    moves: string;           // Canonical notation for this direction
    triggers: string;        // Grouped display e.g. "(R U R' U') (R' F R2 U')..."
    stm: number;             // Slice Turn Metric count
    qtm: number;             // Quarter Turn Metric count
    usagePct: number | null; // Fast-cuber / SpeedCubeDB usage % (0-100), null if custom/auto
    usageSource: 'speedcubedb' | 'community' | 'auto-4dir' | 'custom';
    tags?: string[];         // e.g. ['2-gen', 'rotationless', 'back-slot', 'lefty']
  }

  export interface AlgCase {
    id: string;              // Base ID e.g. "PLL-T", "OLL-33", "F2L-27", "AF2L-14", "ZBLL-T-12"
    subset: CfopSubset;
    group: string;           // e.g. "Adjacent Swap", "Connected Pairs", "Wrong Slot"
    name: string;
    directions: Record<DirectionId, {
      directionalId: string; // e.g. "F2L-27::BL", "OLL-33::180"
      setup: string;         // Canonical setup for this exact slot/angle
      canonicalKey: string;  // State fingerprint preserving exact slot/angle
      variants: AlgVariant[];// Sorted descending by usagePct
    }>;
  }
  ```
- **User Customization (`UserAlgPreference` in IndexedDB keyed by `directionalId`):**
  - `starred: boolean` (`*` toggle per case+direction, plus 1-tap *"Star all 4 directions"* option)
  - `selectedVariantId: string` (the exact alg for that direction that Playground Habit-Breaker compares against!)
  - `customVariants: AlgVariant[]` (user's own edited/added fingertrick algorithms)
  - `personalNote?: string` (recognition cue note for that specific angle)

### 5.5 Playground CFOP Move Analyzer & Habit-Breaker Engine (`cfop-analyzer`)
- **Phase Splitting (Deterministic, Client-Side):**
  - Given the initial scrambled state + timestamped GAN i4 move stream `(move, timestampMs)[]`, replays state forward and backward from solved to detect exact boundaries for:
    - `Cross` (4 bottom edges solved relative to centers — supports configured Cross color / neutral)
    - `F2L-1`, `F2L-2`, `F2L-3`, `F2L-4` (each corner-edge pair inserted into its slot)
    - `OLL` (or merged into `1LLL / ZBLL` if Last Layer solved in one step without intermediate OLL pause)
    - `PLL` (final permutation + trailing AUF)
  - Computes per-phase: `durationMs`, `recognitionPauseMs` (gap before first move of phase), `executionMs`, `stm`, `tps`, and detected **`directionalId`** (`caseId` + exact 4-direction slot/angle `FR/FL/BR/BL` or `0°/90°/180°/270°` prior to any unnecessary `y`/`y'`/`y2` rotation).
- **Habit-Breaker Decision Engine (Core Mod):**
  - For every detected `(caseId, direction)` where the user has a **saved or starred (`*`) algorithm** (checking exact direction first, e.g. `F2L-27::BL`, then falling back to base case if only one direction is saved):
    1. **Did user execute their saved alg?** Check move-sequence equivalence (ignoring leading/trailing AUF and whole-cube rotations) OR match against the saved variant.
       - If **MATCHED**: Check if execution was unusually slow/hesitant (`executionMs > baselineMs * 1.4` or recognition pause `> 1200ms`) → optional soft `"Slow Execution"` note, no habit alarm.
    2. **User deviated from saved alg (e.g., solved via old habit OR clever improvisation):**
       - Let `targetSTM = savedAlg.stm` and `baselineMs = userSrsCard.medianExecMs ?? (targetSTM / userTargetTps * 1000)`.
       - **Case A — Better / Optimal Improvisation:**
         `actualSTM < targetSTM` OR (`actualSTM <= targetSTM + 1` AND `actualTimeMs <= baselineMs * 0.95`) OR phase merged (e.g. X-Cross / multislot / OLL-skip / ZBLL).
         → Verdict: **`BETTER_THAN_SAVED`** (Emerald badge: *"Tốt hơn công thức đã lưu — không cần ôn"*). **No SRS penalty!**
       - **Case B — Old Habit Drift (Worse Execution):**
         `actualSTM > targetSTM + 1` OR `actualTimeMs > baselineMs * 1.15`.
         → Verdict: **`HABIT_DRIFT`** (Orange/Red badge: *"Quán tính cũ: +4 bước / chậm hơn 0.45s so với alg đã lưu"*).
         → Surfaces immediately on a non-intrusive **Post-Solve Habit Strip** on Playground (with 1-tap or `B'4` to drill it now) AND **automatically updates/queues that `caseId` in SRS** (`habitDriftCount++`, sets due date to `NOW` if card exists, or tags it in the `"Habit Queue"` deck so it's the first thing drilled in Training!).

### 5.6 Redesigned Training Engine (`srs-training`)
Specifically fixes all 3 pain points of Acubemy Training for scaling to ~1,000 algorithms:
1. **Instant Flexible Deck Builder:** Filter & combine any mix of:
   - `Cần ôn hôm nay (SRS Due)`
   - `Bị bắt lỗi quán tính (Habit Queue from Playground)` — highlighted with count badge!
   - `Đã gắn sao (*)`
   - Any subset/group (`OLL Dot`, `PLL G-Perms`, `F2L Back Slots`, `ZBLL T`, etc.)
   - Configurable session size (e.g. 10 new + 30 due, or endless drill).
2. **Frictionless Smart Cube Setup with Auto-Recovery:**
   - Computes shortest setup sequence from current physical GAN i4 state to the target case (+ randomized AUF `"" | U | U' | U2` in Drill mode).
   - Live progress highlights completed setup turns; if you accidentally turn wrong during setup, dynamically prepends the exact inverse recovery turn in amber (no restart, no touching screen).
   - Option for **"Continuous Chained Drill"** (skip returning to solved when drilling cyclic cases or jump directly via shortest path from solved).
3. **3-Stage Progressive Mastery Flow:**
   - **Stage 1 — Learn (New Case):** Displays alg chunked into fingertrick triggers `(R U R' U')`, 3D orientation cue, and verifies move-by-move. Must complete 2 clean reps guided → auto-promotes to Stage 2.
   - **Stage 2 — Fade (Assisted Recall):** Hides the alg by default; reveals only the first trigger after a configurable hesitation (`2.5s`) or instantly on `F4`. Must complete 2 clean unassisted reps → graduates to Stage 3 (SRS Active).
   - **Stage 3 — Blind Drill (SRS Real Recognition):** Shows case masked / blank screen (you recognize directly on your physical GAN i4!), applies random AUF, splits **Recognition Time** (setup complete → 1st move) and **Execution Time** (1st move → target state reached). Supports two verification modes:
     - *Strict Alg Mode (default for breaking habits):* Checks that you actually used your saved algorithm (prevents cheating a drill with an old habit!).
     - *State-Only Mode:* Accepts any move sequence that reaches the target state.
4. **FSRS Auto-Grading (`ts-fsrs`):**
   - Automatically maps each Blind Drill attempt to an FSRS rating:
     - **`Again (1)`:** Used hint (`F4`), wrong final state, fell back to old habit in Strict mode, or ≥ 2 wrong turns.
     - **`Hard (2)`:** Solved cleanly, but `recognitionMs > 1800ms` OR `executionMs > targetMs * 1.35` OR 1 stumble/correction.
     - **`Good (3)`:** Clean solve within target recognition (`≤ 1800ms`) and execution (`≤ targetMs * 1.35`).
     - **`Easy (4)`:** Fast snap recognition (`≤ 900ms`) AND crisp execution (`≤ targetMs * 0.95`) with zero mistakes.
   - User can always override the auto-rating hands-free with `B4` (Easy) or `B'4` (Again) right after the rep!

### 5.7 Local Persistence & Phone↔Laptop Backup (`storage-backup`)
- **IndexedDB (`dexie` database `cfop-gan-i4-db`):**
  - `sessions`: `id, name, createdAt, inspectionEnabled`
  - `solves`: `id, sessionId, timestamp, timeMs, penalty, scramble, isSmartCube, tps, stm, habitDriftCount`
  - `solveDetails`: `solveId, moves[], phases[], habitFindings[]` (separated for fast list loading)
  - `algPreferences`: `directionalId, caseId, direction, starred, selectedVariantId, customVariants[], personalNote`
  - `srsCards`: `directionalId, caseId, direction, stage ('new'|'learn'|'fade'|'review'), fsrsCard, habitFlagged, habitDriftCount, medianRecogMs, medianExecMs, reps`
  - `reviewLogs`: `++id, directionalId, timestamp, rating, recogMs, execMs, source ('training'|'playground-habit')`
  - `devices`: `id, name, macAddress, lastConnectedAt`
  - `settings`: `key, value` (cross color, gesture map, thresholds, audio toggles, cube renderer)
- **Manual Backup & Restore (Zero Server):**
  1. **JSON File Export/Import:** Exports complete database snapshot `{ schemaVersion: 1, exportedAt, ... }` as `cfop-trainer-backup-YYYY-MM-DD.json`. Import validates schema via Zod/type-guards and supports **Replace** or **Smart Merge** (merges solves by ID, keeps newer SRS review timestamps).
  2. **Compact Backup Code (`CFOP1:...`):** Compresses core training progress (`algPreferences`, `srsCards`, `settings`, `devices`, and optional recent solves) using `CompressionStream('deflate-raw')` → Base64url + CRC32 verification so you can copy-paste a single text block between phone and laptop in seconds!

---

## 6. Code Style

- **Strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`)**; pure logic modules (`cube-engine`, `gesture-engine`, `cfop-analyzer`, `srs-training`) MUST have **zero React/DOM/WebBluetooth dependencies** so they run deterministically in Vitest.
- **Example canonical module pattern:**

```typescript
export interface HabitEvaluationInput {
  caseId: string;
  actualMoves: readonly string[];
  actualTimeMs: number;
  savedAlgMoves: readonly string[];
  savedAlgStm: number;
  baselineExecMs: number;
  phaseMerged: boolean;
}

export type HabitVerdict =
  | { kind: 'matched'; slowExecution: boolean }
  | { kind: 'better_than_saved'; stmDelta: number; timeDeltaMs: number }
  | { kind: 'habit_drift'; stmDelta: number; timeDeltaMs: number; queueForSrs: true };

export function evaluateHabitVerdict(input: HabitEvaluationInput): HabitVerdict {
  const actualStm = countStm(input.actualMoves);
  const stmDelta = actualStm - input.savedAlgStm;
  const timeDeltaMs = input.actualTimeMs - input.baselineExecMs;

  if (isEquivalentAlg(input.actualMoves, input.savedAlgMoves)) {
    return { kind: 'matched', slowExecution: input.actualTimeMs > input.baselineExecMs * 1.4 };
  }
  if (input.phaseMerged || stmDelta < 0 || (stmDelta <= 1 && input.actualTimeMs <= input.baselineExecMs * 0.95)) {
    return { kind: 'better_than_saved', stmDelta, timeDeltaMs };
  }
  if (stmDelta > 1 || input.actualTimeMs > input.baselineExecMs * 1.15) {
    return { kind: 'habit_drift', stmDelta, timeDeltaMs, queueForSrs: true };
  }
  return { kind: 'better_than_saved', stmDelta, timeDeltaMs };
}
```

---

## 7. Testing Strategy

- **Unit Tests (Vitest — target ≥ 90% coverage on core logic modules):**
  - `cube-engine`: all 18 moves + wide/slice/rotations, inversion, trigger chunking, AUF/rotation invariance, solved-state verification.
  - `gesture-engine`: all 12 4× gestures CW & CCW, window expiration, interleaved move rejection, cooldown debounce, `SOLVING` lock verification, and **`U8` active-timer abort** (7 turns do NOT abort; 8 turns DO abort; interrupted U turns reset counter).
  - `cfop-analyzer`: known full CFOP solves (including White/Yellow cross, rotations, AUF, OLL skip, ZBLL 1-look), Habit-Breaker verdict tests (`matched`, `better_than_saved`, `habit_drift`).
  - `srs-training`: guided setup recovery path after wrong moves, Learn → Fade → Blind Drill transitions, FSRS auto-grading & scheduling intervals.
  - `storage-backup`: round-trip JSON export/import, `CFOP1:...` compress/decompress + corrupted checksum rejection, smart merge conflict handling.
- **Integration Tests (Vitest + Mock GAN i4):** Simulated full solve lifecycle in Playground → Habit Drift detected → queued in Training → drilled to completion → SRS updated.
- **E2E & Visual Verification (Playwright):** Mobile (`390×844`) and Desktop (`1440×900`) checks verifying zero horizontal overflow, ≥44px tap targets, Playground timer + mock GAN i4 solve + `U8` abort, 1,000-alg search/star `*` performance, and backup export/import.

---

## 8. Boundaries

- **Always do:**
  - Keep pure cube/CFOP/gesture/SRS logic strictly decoupled from UI & Web Bluetooth APIs.
  - Run `npm run typecheck && npm run test && npm run build` before finishing any implementation task.
  - Preserve mobile-first layout (`375px+`) with zero horizontal scroll and ≥ 44×44px interactive targets.
  - Validate imported backup JSON / `CFOP1:...` strings before mutating IndexedDB.
- **Ask first:**
  - Adding major runtime dependencies beyond the Tech Stack listed in Section 2.
  - Changing IndexedDB schema versions once persisted user data exists.
  - Modifying default gesture mappings or Habit-Breaker thresholds after approval.
- **Never do:**
  - Add login walls, telemetry/analytics trackers, backend server dependencies, or non-CFOP / non-3x3x3 bloat.
  - Copy proprietary copyrighted prose/branding/assets directly from Acubemy (build clean original code & use open/MIT/public algorithm datasets).
  - Trigger any of the 12 standard 4× gestures while the Playground timer is actively running (only `U8` abort is allowed).
  - Commit secrets or skip/weaken failing unit tests.

---

## 9. Success Criteria

1. App opens directly on **Playground** (no landing page) and renders cleanly with zero horizontal overflow at `390×844` (phone) and `1440×900` (laptop).
2. Connects to **GAN i4** via Web Bluetooth (with MAC auto-discovery + manual MAC fallback), syncs real-time moves & gyro, and runs full random-state 3x3x3 scrambles client-side offline.
3. All **12 context-aware 4× cube gestures** work reliably, are remappable in Settings, stay locked during `SOLVING`, and **`U8`** reliably aborts an active Playground solve without touching the screen.
4. Algorithm Library holds **735+ base CFOP cases across all 4 directions (>2,900 directional slots)** (`F2L`, `AF2L`, `OLL`, `PLL`, `COLL`, `WV`, `ZBLL`, plus unlimited Custom cases), displays multi-variant usage % + STM + 3D step-by-step animation, supports per-direction `*` bookmarking, and scrolls/filters at 60fps on mobile.
5. Playground CFOP Move Analyzer accurately splits solves into phases, identifies cases, distinguishes **`better_than_saved`** vs **`habit_drift`**, displays instant post-solve feedback, and automatically queues `habit_drift` cases into Training SRS.
6. Redesigned Training executes the **Learn → Fade → Blind Drill** loop with guided GAN i4 setup + wrong-move auto-recovery + randomized AUF + `ts-fsrs` auto-grading.
7. Manual **JSON File** and **Compact Backup Code (`CFOP1:...`)** export and restore all progress cleanly between phone and laptop with zero data loss.

---

## 10. Resolved Decisions (Confirmed by User)

1. **Habit-Breaker Threshold:** Defaults to flagging old habits when deviating from the saved alg **and** `actualSTM > targetSTM + 1` **or** `actualTimeMs > baselineExecMs * 1.15` (tunable in Settings). Better/shorter/faster improvisations are rewarded and never force SRS review.
2. **4-Direction CFOP Catalog Scope:** Preloads **F2L (41) + AF2L (~54) + OLL (57) + PLL (21) + COLL (42) + WV (27) + ZBLL (493)** — all supporting **4 horizontal directions/slots** (`FR/FL/BR/BL` & `0°/90°/180°/270°`, >2,900 directional slots cleanly organized via base-case + 4-direction switcher) + custom alg/JSON import.
3. **`U8` Active-Timer Abort:** Defaults to **Cancel without saving** (with an optional Settings toggle to save aborted attempts as `DNF`).
4. **Approval:** Spec approved on 2026-12-21; implementation plan saved in [tasks/plan.md](./tasks/plan.md) and task checklist in [tasks/todo.md](./tasks/todo.md).
