import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  buildCaseLookupIndex,
  loadCoreSubsets,
  resolveDirectionalCase,
} from '../../src/modules/alg-catalog';
import { MockGanCubeClient } from '../../src/modules/gan-ble';
import { syncSolveHistoryToSrs } from '../../src/modules/srs-training';
import {
  createTrainerDb,
  exportDatabaseSnapshot,
  listRecordedSolves,
  listSolvesBySession,
  saveSolveWithDetail,
  toggleStarDirection,
  type SolveDetailRecord,
  type SolveRecord,
  type TrainerDb,
} from '../../src/modules/storage-backup';
import { SessionsSheet } from '../../src/features/playground/SessionsSheet';
import { useAppStore } from '../../src/stores/useAppStore';

const testDbs: TrainerDb[] = [];

function freshDb(label: string): TrainerDb {
  const db = createTrainerDb(`sess-incog-${label}-${Date.now()}-${Math.random()}`);
  testDbs.push(db);
  return db;
}

afterEach(async () => {
  cleanup();
  await useAppStore.getState().disconnectSmartCube();
  useAppStore.getState().setSessionsSheetOpen(false);
  while (testDbs.length > 0) {
    const db = testDbs.pop();
    if (db) {
      db.close();
      await db.delete();
    }
  }
});

function makeDummySolve(id: string, sessionId: string, ts: number): {
  solve: SolveRecord;
  detail: SolveDetailRecord;
} {
  return {
    solve: {
      id,
      sessionId,
      timestamp: ts,
      timeMs: 12_340,
      penalty: 'none',
      scramble: "R U R' U'",
      isSmartCube: true,
      stm: 45,
      tps: 3.65,
      fluencyPct: 72,
      deviceName: 'GAN i4',
      crossMs: 2000,
      f2lMs: 6000,
      ollMs: 2000,
      pllMs: 2340,
      habitDriftCount: 0,
    },
    detail: {
      solveId: id,
      moves: [{ move: 'R', timestampMs: 100 }],
      phases: [],
      habitFindings: [],
    },
  };
}

describe('Clear All Solves in Session & Incognito (Ẩn danh) Mode', () => {
  it('clears all solves and solveDetails in a session without deleting the session or affecting other sessions', async () => {
    const db = freshDb('clear-all');
    await useAppStore.getState().init(db);

    const defaultId = useAppStore.getState().activeSessionId;
    const s1 = makeDummySolve('s-def-1', defaultId, 1000);
    const s2 = makeDummySolve('s-def-2', defaultId, 2000);
    await saveSolveWithDetail(db, s1.solve, s1.detail);
    await saveSolveWithDetail(db, s2.solve, s2.detail);

    // Create second session and add 1 solve to it
    await useAppStore.getState().createSession('Session 2');
    const secondId = useAppStore.getState().activeSessionId;
    const s3 = makeDummySolve('s-sec-1', secondId, 3000);
    await saveSolveWithDetail(db, s3.solve, s3.detail);

    // Select Default Session back so it's active with 2 solves
    await useAppStore.getState().selectSession(defaultId);
    expect(useAppStore.getState().solves).toHaveLength(2);

    // Clear all solves in Default Session
    const deletedCount = await useAppStore.getState().clearSessionSolves(defaultId);
    expect(deletedCount).toBe(2);
    expect(useAppStore.getState().solves).toHaveLength(0);
    expect(useAppStore.getState().sessions.some((s) => s.id === defaultId)).toBe(true);
    expect(await listSolvesBySession(db, defaultId)).toHaveLength(0);
    expect(await db.solveDetails.get('s-def-1')).toBeUndefined();
    expect(await db.solveDetails.get('s-def-2')).toBeUndefined();

    // Second session must be completely untouched!
    expect(await listSolvesBySession(db, secondId)).toHaveLength(1);
    expect(await db.solveDetails.get('s-sec-1')).toBeDefined();
  });

  it('requires 2-step confirmation in SessionsSheet to clear all solves in a session', async () => {
    const db = freshDb('clear-ui');
    await useAppStore.getState().init(db);

    const defaultId = useAppStore.getState().activeSessionId;
    const s1 = makeDummySolve('s-ui-1', defaultId, 1000);
    const s2 = makeDummySolve('s-ui-2', defaultId, 2000);
    await saveSolveWithDetail(db, s1.solve, s1.detail);
    await saveSolveWithDetail(db, s2.solve, s2.detail);
    await useAppStore.getState().selectSession(defaultId);
    useAppStore.getState().setSessionsSheetOpen(true);

    render(<SessionsSheet />);

    const clearBtn = await screen.findByTestId(`clear-session-solves-${defaultId}`);
    await waitFor(() => {
      expect(clearBtn.textContent).toContain('Xóa toàn bộ lượt giải (2)');
    });

    // 1st click arms confirmation — solves MUST still exist!
    fireEvent.click(clearBtn);
    expect(clearBtn.textContent).toContain('Bấm lại để xóa 2 lượt');
    expect(await listSolvesBySession(db, defaultId)).toHaveLength(2);

    // 2nd click executes clear!
    fireEvent.click(clearBtn);
    await waitFor(async () => {
      expect(await listSolvesBySession(db, defaultId)).toHaveLength(0);
    });
    expect(useAppStore.getState().solves).toHaveLength(0);
  });

  it('completely isolates Incognito (Ẩn danh) sessions from DB solves, History, Insights, Smart SRS, Habit Drift, and Backup', async () => {
    const db = freshDb('incognito-isolation');
    await useAppStore.getState().init(db);

    const store = useAppStore.getState();
    const pllCase = store.coreCases.find((c) => c.subset === 'PLL' && /T perm/i.test(c.name))!;
    const pll0 = resolveDirectionalCase(pllCase, '0');
    const savedAlg = pll0.variants[0]!.moves;

    // Star T perm so a normal session WOULD trigger habit drift + SRS + suggestions
    await toggleStarDirection(db, pllCase.id, '0', true);
    await store.saveSettingsPatch({
      crossColorMode: 'dual',
      showRefreshSuggestions: true,
      autoPenalizeOverturns: false,
    });

    // Create an Incognito session
    await useAppStore.getState().createSession('Warmup Ẩn Danh', { incognito: true });
    const incognitoId = useAppStore.getState().activeSessionId;
    expect(useAppStore.getState().sessions.find((s) => s.id === incognitoId)?.incognito).toBe(true);

    // Connect mock GAN i4 and perform an inefficient solve (would normally trigger habit drift!)
    await useAppStore.getState().connectSmartCube(true);
    const mock = useAppStore.getState().client as MockGanCubeClient;

    useAppStore.getState().setScramble(pll0.setup);
    mock.emitAlg(pll0.setup, { startTimestampMs: 1000, stepMs: 10 });

    const inefficient = "R U R' U' ".repeat(6) + savedAlg;
    mock.emitAlg(inefficient, { startTimestampMs: 2000, stepMs: 80 });

    // Live ephemeral UI STILL works (shows solve in RAM + CFOP split detail!)
    await waitFor(() => {
      expect(useAppStore.getState().solves).toHaveLength(1);
    });
    const ephemeralSolve = useAppStore.getState().solves[0]!;
    expect(useAppStore.getState().lastSolveDetail?.solveId).toBe(ephemeralSolve.id);
    // Open solve detail from RAM works cleanly!
    await useAppStore.getState().openSolveDetail(ephemeralSolve.id);
    expect(useAppStore.getState().selectedSolveDetail?.solveId).toBe(ephemeralSolve.id);

    // STRICT ISOLATION: ZERO bytes persisted to IndexedDB solves, solveDetails, srsCards, reviewLogs, or suggestions!
    expect(await db.solves.count()).toBe(0);
    expect(await db.solveDetails.count()).toBe(0);
    expect(await db.srsCards.count()).toBe(0);
    expect(await db.reviewLogs.count()).toBe(0);
    expect(useAppStore.getState().postSolveSuggestions).toHaveLength(0);
    expect(useAppStore.getState().habitQueueCount).toBe(0);
    expect(await listRecordedSolves(db)).toHaveLength(0);

    // Switching away and returning starts with a clean empty ephemeral slate
    const defaultId = useAppStore.getState().sessions.find((s) => !s.incognito)!.id;
    await useAppStore.getState().selectSession(defaultId);
    await useAppStore.getState().selectSession(incognitoId);
    expect(useAppStore.getState().solves).toHaveLength(0);
  });

  it('excludes previously saved solves from History, Insights, Smart SRS, and Backup if an existing session is toggled to Incognito', async () => {
    const db = freshDb('incognito-existing');
    await useAppStore.getState().init(db);

    const cases = await loadCoreSubsets();
    const lookupIndex = buildCaseLookupIndex(cases);

    const defaultId = useAppStore.getState().activeSessionId;
    const normalSolve = makeDummySolve('s-normal-1', defaultId, 1000);
    await saveSolveWithDetail(db, normalSolve.solve, normalSolve.detail);

    await useAppStore.getState().createSession('Practice');
    const practiceId = useAppStore.getState().activeSessionId;
    const practiceSolve = makeDummySolve('s-practice-1', practiceId, 2000);
    await saveSolveWithDetail(db, practiceSolve.solve, practiceSolve.detail);

    // Before toggling Incognito: both solves appear in recorded history & backup
    expect(await listRecordedSolves(db)).toHaveLength(2);

    // Toggle Practice session to Incognito!
    await useAppStore.getState().setSessionIncognito(practiceId, true);

    // History/Insights query MUST exclude Practice solves
    const recorded = await listRecordedSolves(db);
    expect(recorded.map((s) => s.id)).toEqual(['s-normal-1']);

    // Backup export MUST exclude Incognito session solves & details
    const snapshot = await exportDatabaseSnapshot(db);
    expect(snapshot.data.solves.map((s) => s.id)).toEqual(['s-normal-1']);
    expect(snapshot.data.solveDetails.map((d) => d.solveId)).toEqual(['s-normal-1']);

    // Smart SRS history sync MUST skip Incognito session solves
    const syncRes = await syncSolveHistoryToSrs(db, lookupIndex, 4.5, { forceRebuild: true });
    expect(syncRes.totalAnalyzedSolves).toBe(1);
  });
});
