import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { SolveSidebarList } from '../../src/features/playground/SolveSidebarList';
import { HistoryView } from '../../src/features/data/HistoryView';
import {
  DEFAULT_GYRO_RETENTION_LATEST,
  collectProtectedPbSolveIds,
  createTrainerDb,
  pruneOldGyroFrames,
  saveSolveWithDetail,
  type SolveDetailRecord,
  type SolveRecord,
} from '../../src/modules/storage-backup';
import { useAppStore } from '../../src/stores/useAppStore';

function makeSolve(
  id: string,
  timeMs: number,
  timestamp: number,
  sessionId = 'default',
  penalty: SolveRecord['penalty'] = 'none',
): SolveRecord {
  return {
    id,
    sessionId,
    timestamp,
    scramble: "R U R' U'",
    timeMs,
    penalty,
    isSmartCube: true,
    deviceName: 'GANi4_TEST',
    stm: 52,
    tps: Number((52 / (timeMs / 1000)).toFixed(2)),
    fluencyPct: 78,
    crossMs: 1200,
    f2lMs: Math.max(1000, timeMs - 4200),
    ollMs: 1500,
    pllMs: 1500,
    habitDriftCount: 0,
  };
}

function makeDetail(solveId: string): SolveDetailRecord {
  return {
    solveId,
    moves: [
      { move: 'R', timestampMs: 100 },
      { move: 'U', timestampMs: 220 },
      { move: "R'", timestampMs: 340 },
      { move: "U'", timestampMs: 460 },
    ],
    phases: [
      {
        phase: 'Cross',
        startMoveIdx: 0,
        endMoveIdx: 4,
        moves: ['R', 'U', "R'", "U'"],
        stm: 4,
        durationMs: 460,
        recognitionMs: 0,
        executionMs: 460,
        tps: 8.7,
        fluencyPct: 100,
      },
    ],
    habitFindings: [],
    gyroFrames: [
      { tMs: 0, q: [0, 0, 0, 1] },
      { tMs: 220, q: [0.05, 0.1, 0, 0.99] },
      { tMs: 460, q: [0, 0, 0, 1] },
    ],
  };
}

function mockScrollViewport(width: number, height: number): () => void {
  const origW = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
  const origH = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => width,
  });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => height,
  });
  return () => {
    if (origW) Object.defineProperty(HTMLElement.prototype, 'clientWidth', origW);
    if (origH) Object.defineProperty(HTMLElement.prototype, 'clientHeight', origH);
  };
}

describe('Scale, Virtualization & Gyro Retention (V2 Phase 3)', () => {
  it('virtualizes SolveSidebarList cleanly for 600 solves without mounting all 600 rows', () => {
    const restoreViewport = mockScrollViewport(220, 600);
    const baseTs = 1_700_000_000_000;
    const solves: SolveRecord[] = Array.from({ length: 600 }, (_, i) =>
      makeSolve(`s-${i}`, 10_000 + (i % 50) * 100, baseTs - i * 1000),
    );
    const onOpen = vi.fn();

    try {
      render(
        <SolveSidebarList
          solves={solves}
          bestSingle={10_000}
          confirmClearSession={false}
          onToggleClear={() => {}}
          onCancelClear={() => {}}
          onOpenSolveDetail={onOpen}
        />,
      );

      const listEl = screen.getByTestId('sidebar-solve-list');
      const renderedButtons = listEl.querySelectorAll('button');
      expect(renderedButtons.length).toBeGreaterThan(5);
      expect(renderedButtons.length).toBeLessThan(80);
      expect(screen.getAllByText('PB').length).toBeGreaterThanOrEqual(1);
    } finally {
      restoreViewport();
    }
  });

  it('virtualizes HistoryView beyond the old 120-row cap for 250 solves', async () => {
    const restoreViewport = mockScrollViewport(720, 420);
    const db = createTrainerDb(`hist-virt-${Date.now()}-${Math.random()}`);
    await db.sessions.put({
      id: 'default',
      name: 'Default Session',
      createdAt: 1_700_000_000_000,
      inspectionEnabled: false,
    });
    const baseTs = 1_700_000_000_000;
    const solves: SolveRecord[] = Array.from({ length: 250 }, (_, i) =>
      makeSolve(`h-${i}`, 11_000 + (i % 40) * 120, baseTs + i * 1000),
    );
    await db.solves.bulkPut(solves);

    const prevDb = useAppStore.getState().db;
    const prevSessions = useAppStore.getState().sessions;
    useAppStore.setState({
      db,
      sessions: [
        {
          id: 'default',
          name: 'Default Session',
          createdAt: 1_700_000_000_000,
          inspectionEnabled: false,
        },
      ],
    });

    try {
      render(<HistoryView onBack={() => {}} />);
      await waitFor(() => {
        expect(screen.getByTestId('history-virtual-list').getAttribute('data-total-solves')).toBe(
          '250',
        );
      });
      expect(screen.getByText('Time (250)')).toBeTruthy();
      const virtualRows = screen
        .getByTestId('history-virtual-list')
        .querySelectorAll('[data-index]');
      expect(virtualRows.length).toBeGreaterThan(5);
      expect(virtualRows.length).toBeLessThan(60);
    } finally {
      restoreViewport();
      useAppStore.setState({ db: prevDb, sessions: prevSessions });
      await db.delete();
    }
  });

  it('collectProtectedPbSolveIds preserves Single Best, Top 3 per session, Best Ao5 & Best Ao12', () => {
    const baseTs = 1_700_000_000_000;
    // Build 18 chronological solves in session A:
    // - solve-0 (oldest): 7.80s (Single Best PB)
    // - solve-1..solve-5: 9.10..9.50s (Best Ao5 window)
    // - solve-6: 24.00s (slow non-PB outlier)
    // - solve-7..solve-17: 15.00..16.00s
    const solves: SolveRecord[] = [
      makeSolve('solve-0', 7_800, baseTs + 1_000, 'sess-a'),
      makeSolve('solve-1', 9_100, baseTs + 2_000, 'sess-a'),
      makeSolve('solve-2', 9_200, baseTs + 3_000, 'sess-a'),
      makeSolve('solve-3', 9_300, baseTs + 4_000, 'sess-a'),
      makeSolve('solve-4', 9_400, baseTs + 5_000, 'sess-a'),
      makeSolve('solve-5', 9_500, baseTs + 6_000, 'sess-a'),
      makeSolve('solve-6', 24_000, baseTs + 7_000, 'sess-a'),
      ...Array.from({ length: 11 }, (_, idx) =>
        makeSolve(`solve-${7 + idx}`, 15_000 + idx * 100, baseTs + (8 + idx) * 1000, 'sess-a'),
      ),
      // Extra solve in session B (its own single PB)
      makeSolve('sess-b-best', 13_500, baseTs + 500, 'sess-b'),
    ];

    const protectedIds = collectProtectedPbSolveIds(solves);
    // Single Best & Top 3
    expect(protectedIds.has('solve-0')).toBe(true);
    expect(protectedIds.has('sess-b-best')).toBe(true);
    // Best Ao5 window (solve-0..solve-4 or solve-1..solve-5)
    expect(protectedIds.has('solve-1')).toBe(true);
    expect(protectedIds.has('solve-2')).toBe(true);
    expect(protectedIds.has('solve-3')).toBe(true);
    expect(protectedIds.has('solve-4')).toBe(true);
    // Slow outlier outside best Ao5/Ao12 windows & not top 3 -> check Ao12 window:
    // Window solve-0..solve-11 includes solve-6 (trimmed as worst!), so let's verify solve-17 (slowest late non-PB) is NOT protected
    expect(protectedIds.has('solve-17')).toBe(false);
    expect(protectedIds.has('solve-16')).toBe(false);
  });

  it('pruneOldGyroFrames keeps latest N solves + PB milestones while pruning older non-PB gyroFrames and preserving moves/phases', async () => {
    const db = createTrainerDb(`gyro-prune-${Date.now()}-${Math.random()}`);
    const baseTs = 1_700_000_000_000;

    try {
      // 20 solves:
      // - solve-0 (oldest): 6.90s -> Overall Single Best PB
      // - solve-1..solve-5: 9.00..9.40s -> Best Ao5
      // - solve-6..solve-14: slow 21.00..25.00s non-PB solves (solve-12..solve-14 are well outside Best Ao12 window!)
      // - solve-15..solve-19: latest 5 solves (16.00..16.40s)
      const records: SolveRecord[] = [
        makeSolve('solve-0', 6_900, baseTs + 1_000),
        makeSolve('solve-1', 9_000, baseTs + 2_000),
        makeSolve('solve-2', 9_100, baseTs + 3_000),
        makeSolve('solve-3', 9_200, baseTs + 4_000),
        makeSolve('solve-4', 9_300, baseTs + 5_000),
        makeSolve('solve-5', 9_400, baseTs + 6_000),
        ...Array.from({ length: 9 }, (_, i) =>
          makeSolve(`solve-${6 + i}`, 21_000 + i * 500, baseTs + (7 + i) * 1000),
        ),
        ...Array.from({ length: 5 }, (_, i) =>
          makeSolve(`solve-${15 + i}`, 16_000 + i * 100, baseTs + (16 + i) * 1000),
        ),
      ];

      await db.solves.bulkPut(records);
      await db.solveDetails.bulkPut(records.map((r) => makeDetail(r.id)));

      const prunedCount = await pruneOldGyroFrames(db, { keepLatest: 5 });
      expect(prunedCount).toBeGreaterThanOrEqual(3);

      // 1. Old Overall Single Best PB KEEPS gyroFrames
      const pbDetail = await db.solveDetails.get('solve-0');
      expect(pbDetail?.gyroFrames?.length).toBe(3);

      // 2. Old Best Ao5 solves KEEP gyroFrames
      for (const id of ['solve-1', 'solve-2', 'solve-3', 'solve-4']) {
        const d = await db.solveDetails.get(id);
        expect(d?.gyroFrames?.length).toBe(3);
      }

      // 3. Latest 5 solves KEEP gyroFrames
      for (const id of ['solve-15', 'solve-16', 'solve-17', 'solve-18', 'solve-19']) {
        const d = await db.solveDetails.get(id);
        expect(d?.gyroFrames?.length).toBe(3);
      }

      // 4. Old non-PB solve (solve-14, slow 25.0s, outside Best Ao12 & latest 5) has gyroFrames pruned,
      //    while moves, phases, and habitFindings remain 100% intact!
      const prunedDetail = await db.solveDetails.get('solve-14');
      expect(prunedDetail?.gyroFrames).toBeUndefined();
      expect(prunedDetail?.moves.length).toBe(4);
      expect(prunedDetail?.phases.length).toBe(1);
      expect(prunedDetail?.habitFindings).toEqual([]);
    } finally {
      await db.delete();
    }
  });

  it('saveSolveWithDetail automatically enforces DEFAULT_GYRO_RETENTION_LATEST (100) + PB preservation', async () => {
    expect(DEFAULT_GYRO_RETENTION_LATEST).toBe(100);
    const db = createTrainerDb(`gyro-auto-${Date.now()}-${Math.random()}`);
    const baseTs = 1_700_000_000_000;

    try {
      // Seed 104 solves directly (solve-0 = fast PB 6.50s, solve-1..solve-3 = very slow 30s non-PBs,
      // solve-4..solve-103 = steady 13s solves)
      const seedSolves: SolveRecord[] = [
        makeSolve('pb-single-old', 6_500, baseTs + 1_000),
        makeSolve('slow-old-1', 30_000, baseTs + 2_000),
        makeSolve('slow-old-2', 31_000, baseTs + 3_000),
        makeSolve('slow-old-3', 32_000, baseTs + 4_000),
        ...Array.from({ length: 100 }, (_, i) =>
          makeSolve(`recent-${i}`, 13_000 + (i % 5) * 100, baseTs + (5 + i) * 1000),
        ),
      ];
      await db.solves.bulkPut(seedSolves);
      await db.solveDetails.bulkPut(seedSolves.map((s) => makeDetail(s.id)));

      // Saving the 105th solve with gyroFrames triggers automatic retention pruning
      const newest = makeSolve('recent-100', 13_200, baseTs + 200_000);
      await saveSolveWithDetail(db, newest, makeDetail(newest.id));

      // Old PB single keeps gyroFrames forever!
      expect((await db.solveDetails.get('pb-single-old'))?.gyroFrames?.length).toBe(3);
      // Newest solve keeps gyroFrames!
      expect((await db.solveDetails.get('recent-100'))?.gyroFrames?.length).toBe(3);
      // Old slow non-PB solves have gyroFrames pruned while preserving moves & phases!
      for (const oldSlowId of ['slow-old-1', 'slow-old-2', 'slow-old-3']) {
        const d = await db.solveDetails.get(oldSlowId);
        expect(d?.gyroFrames).toBeUndefined();
        expect(d?.moves.length).toBe(4);
        expect(d?.phases.length).toBe(1);
      }
    } finally {
      await db.delete();
    }
  });
});
