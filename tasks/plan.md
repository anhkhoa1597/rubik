# Implementation Plan: CFOP GAN i4 Trainer

- **Spec:** [SPEC.md](../SPEC.md)
- **Intent:** [docs/intent/cfop-gan-i4-trainer.md](../docs/intent/cfop-gan-i4-trainer.md)
- **Design System:** [design-system/cfop-trainer/MASTER.md](../design-system/cfop-trainer/MASTER.md)
- **Task Tracker:** [tasks/todo.md](./todo.md)

---

## Overview

We are building a local-first, minimalist, mobile-first 3x3x3 **CFOP Smart Cube Trainer** tailored for the **GAN i4**, opening straight into **Playground** (no landing page). The system combines four core capabilities: (1) a live GAN i4 **Playground** with random-state scrambles, stats, and `U8` emergency timer abort; (2) a **4-Direction CFOP Move Analyzer & Habit-Breaker** that detects F2L/AF2L/OLL/PLL/ZBLL cases across all 4 slots/angles and auto-queues only suboptimal old habits into SRS; (3) a **4-Direction ~1,000+ CFOP Algorithm Library** with fast-cuber usage %, Star `*` bookmarks, and 3D step animation; and (4) a redesigned hands-free **Training Engine** (Learn → Fade → Blind Drill + guided wrong-move auto-recovery + `ts-fsrs` auto-grading + 12 context-aware 4× cube gestures), backed by Dexie IndexedDB and JSON/Code (`CFOP1:...`) manual backup.

---

## Architecture Decisions

1. **Pure Logic Core (`src/modules/*`) vs Thin React Feature Views (`src/features/*`):**
   - `cube-engine`, `gesture-engine`, `alg-catalog`, `cfop-analyzer`, and `srs-training` contain **zero React/DOM/WebBluetooth imports**. Every mathematical rule (4-direction transforms, `U8` abort, CFOP phase splitting, Habit-Breaker verdicts, FSRS auto-grading, backup compression) is deterministically unit-tested in Vitest before UI wiring.
2. **4-Direction First-Class Data Model (`directionalId = "${caseId}::${dir}"`):**
   - Instead of duplicating 2,900 raw entries in UI lists, cases are stored as base cases (`F2L`, `AF2L`, `OLL`, `PLL`, `COLL`, `WV`, `ZBLL`, `CUSTOM`) paired with a deterministic 4-direction transform engine (`FR/FL/BR/BL` via L↔R & F↔B mirroring + `0°/90°/180°/270°` via `y/y2/y'` conjugation) plus hand-curated overrides where popular rotationless/back-slot SpeedCubeDB algs differ from simple mirrors.
   - User preferences (`starred`, `selectedVariantId`, `customVariants`) and `srsCards` are keyed by `directionalId`, giving independent mastery & habit tracking for every angle!
3. **Dual-Path GAN i4 Integration + Deterministic Mock Mode:**
   - Production uses `gan-web-bluetooth@3.0.2` with MAC auto-discovery and an indexed manual-MAC fallback modal (essential for iOS Bluefy and browsers without `watchAdvertisements`).
   - A hidden `?mockCube=1` mock BLE adapter emits identical `MoveEvent`/`FaceletsEvent`/`GyroEvent` streams so every flow (Playground timing, `U8` abort, 12 gestures, guided setup recovery, Habit-Breaker) is verifiable in CI and headless Playwright without physical hardware.
4. **Mobile-First Performance Budget for 1,000+ Cases:**
   - Pure CSS 3D cube renderer by default (60fps on phones with near-zero GPU memory/battery overhead) + `@tanstack/react-virtual` for instant 60fps filtering/scrolling across the full 4-direction CFOP catalog.
   - Lazy-loaded JSON shards per CFOP subset (`f2l.json`, `af2l.json`, `oll.json`, `pll.json`, `coll.json`, `wv.json`, `zbll.json`) so initial Playground load stays fast on mobile networks.
5. **Zero-Server Phone↔Laptop Portability:**
   - Full snapshot via `.json` file export/import + compact copy-paste `CFOP1:...` code (`CompressionStream('deflate-raw')` + Base64url + CRC32 checksum) with Smart Merge support.

---

## Dependency Graph

```text
Task 1 (Scaffold + Tokens)
   └── Task 2 (cube-engine: 3x3 math + 4-dir transforms)
          ├── Task 3 (cube-engine: scramble worker + CSS 3D animator)
          ├── Task 4 (gan-ble: GAN i4 BLE + MAC fallback + Mock emitter)
          ├── Task 5 (gesture-engine: 12x 4-turn + U8 active-timer abort)
          └── Task 7 (alg-catalog: 4-dir F2L/AF2L/OLL/PLL/COLL/WV/ZBLL + usage %)
                 ├── Task 6 (storage-backup: Dexie v4 + JSON & CFOP1 codec)
                 ├── Task 8 (cfop-analyzer: 4-dir phase split + Habit-Breaker)
                 └── Task 11 (srs-training: Learn/Fade/Drill + recovery + ts-fsrs)
                        │
                        ├── Task 9  (App Shell + Playground View + U8 + Gesture HUD)
                        ├── Task 10 (Post-Solve Habit Banner + CFOP Analysis Drawer)
                        ├── Task 12 (Training View + 12-Gesture Hands-Free Controls)
                        ├── Task 13 (Virtualized 4-Dir Algorithms View + 3D Player)
                        └── Task 14 (Settings, 12-Gesture Remapper & Backup/Restore UI)
                               └── Task 15 (Playwright Mobile/Desktop E2E & UI Polish)
```

---

## Phased Execution Summary

- **Phase 1 — Foundation (Tasks 1–3):** Project scaffold, design tokens, pure 3x3x3 state & 4-direction transform math, Kociemba scramble worker, CSS 3D cube & step animator. → *Checkpoint 1*
- **Phase 2 — Hardware, Gestures & Storage (Tasks 4–6):** GAN i4 BLE driver + mock adapter, 12+1 (`U8`) gesture detector, Dexie v4 database + JSON/`CFOP1:...` backup codec. → *Checkpoint 2*
- **Phase 3 — 4-Dir Catalog, Habit-Breaker & Playground (Tasks 7–10):** 4-direction CFOP datasets with popularity %, CFOP phase splitter & Habit-Breaker engine, mobile-first Playground UI + Post-Solve Habit Banner & Analysis Drawer. → *Checkpoint 3*
- **Phase 4 — Redesigned Training & Algorithms UI (Tasks 11–13):** Guided setup recovery + Learn/Fade/Blind Drill + `ts-fsrs` auto-grader, full Training UI with hands-free gestures, virtualized 4-direction Algorithms browser with Star `*` & 3D player. → *Checkpoint 4*
- **Phase 5 — Settings, Backup UI & Verification (Tasks 14–15):** Device/MAC manager, 12-gesture remapper, threshold controls, Backup/Restore UI, Playwright mobile (`390×844`) & desktop (`1440×900`) E2E + `ui-ux-pro-max` checklist pass. → *Checkpoint 5*

---

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| **Web Bluetooth MAC unavailable on iOS Bluefy / Mobile Chrome** (GAN Gen2–4 AES key derivation needs MAC) | High | Implement `watchAdvertisements` auto-discovery first, fall back cleanly to a 1-time MAC input modal with visual hint (how to find GAN i4 MAC), and persist in Dexie `devices` table for instant future reconnects. |
| **False-positive gesture firing during fast solves or AUF spam** | High | Lock all 12 standard 4× gestures during `SOLVING`; allow ONLY `U8` (8 consecutive clockwise `U` turns within `3000ms`) to abort active solve. Add configurable time window (`1800ms`) + `500ms` post-trigger cooldown. |
| **CFOP phase/case detection errors when user rotates (`y/y'/y2`) or solves non-White cross** | High | Normalize move stream through tracked cube orientation; support White / Dual-Neutral / Full Color-Neutral cross detection; test extensively against real CFOP solves including rotations, AUF, OLL skips, and back-slot F2L. |
| **4-Direction mirroring producing awkward fingertricks** | Med | Pair automatic mathematical transforms (`L↔R`, `F↔B`, `y/y2/y'`) with hand-curated SpeedCubeDB variants for high-frequency F2L/AF2L/OLL/PLL cases and let the user pick/override any angle's preferred alg. |
| **Large ZBLL + 4-dir dataset slowing mobile initial load** | Med | Split static data into lazy-loaded per-subset JSON shards + virtualize list rendering with `@tanstack/react-virtual`. |
| **Backup Code (`CFOP1:...`) too long if user has 10,000 solves** | Med | Include full preferences, custom algs, stars `*`, FSRS cards, and recent solves in `CFOP1:...` (keeping it compact for copy-paste), while JSON File Export carries complete raw move-trace history. |
