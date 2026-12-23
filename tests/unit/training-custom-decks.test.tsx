import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  SOLVED_FACELETS,
  applyAlg,
  applyMove,
  expandToPhysicalOuterMoves,
  parseAlg,
} from '../../src/modules/cube-engine';
import {
  createTrainerDb,
  decodeBackupCode,
  encodeBackupCode,
  exportDatabaseSnapshot,
  listTrainingDecks,
  restoreBackupSnapshot,
  saveTrainingDeck,
  type TrainerDb,
} from '../../src/modules/storage-backup';
import { loadCoreSubsets } from '../../src/modules/alg-catalog';
import {
  buildTrainingDeckFromIds,
  pickNextQueuePosition,
  pickScrambleIndex,
} from '../../src/modules/srs-training';
import { useAppStore } from '../../src/stores/useAppStore';
import { useTrainingStore } from '../../src/features/training/useTrainingStore';
import { TrainingPage } from '../../src/features/training/TrainingPage';

const dbs: TrainerDb[] = [];

function freshDb(name: string): TrainerDb {
  const db = createTrainerDb(`training-decks-${name}-${Date.now()}-${Math.random()}`);
  dbs.push(db);
  return db;
}

afterEach(async () => {
  cleanup();
  useTrainingStore.getState().exitSession();
  useTrainingStore.setState({ hubTabManualOverride: false });
  await useAppStore.getState().disconnectSmartCube();
  while (dbs.length > 0) {
    const db = dbs.pop();
    if (db) {
      db.close();
      await db.delete();
    }
  }
});

describe('training custom sessions & Random / Loop / Drill queue engine', () => {
  it('advances queue accurately for random, loop, and drill (N reps per case) modes', () => {
    // 1. Loop mode: 0 -> 1 -> 2 -> 0 (loopRound 1 -> 2)
    const l1 = pickNextQueuePosition({
      queueMode: 'loop',
      deckLength: 3,
      currentIndex: 0,
      drillRepIndex: 0,
      drillCount: 3,
      loopRound: 1,
    });
    expect(l1).toEqual({ nextIndex: 1, nextDrillRepIndex: 0, nextLoopRound: 1, sessionComplete: false });

    const lWrap = pickNextQueuePosition({
      queueMode: 'loop',
      deckLength: 3,
      currentIndex: 2,
      drillRepIndex: 0,
      drillCount: 3,
      loopRound: 1,
    });
    expect(lWrap).toEqual({ nextIndex: 0, nextDrillRepIndex: 0, nextLoopRound: 2, sessionComplete: false });

    // 2. Random mode: never repeats the exact same index back-to-back when deckLength > 1
    for (let curr = 0; curr < 3; curr++) {
      for (const r of [0, 0.25, 0.5, 0.99]) {
        const res = pickNextQueuePosition({
          queueMode: 'random',
          deckLength: 3,
          currentIndex: curr,
          drillRepIndex: 0,
          drillCount: 3,
          loopRound: 1,
          rng: () => r,
        });
        expect(res.nextIndex).not.toBe(curr);
        expect(res.nextIndex).toBeGreaterThanOrEqual(0);
        expect(res.nextIndex).toBeLessThan(3);
        expect(res.sessionComplete).toBe(false);
      }
    }

    // 3. Drill mode: stays locked on the same fixed algorithm continuously (unlimited reps)
    const d1 = pickNextQueuePosition({
      queueMode: 'drill',
      deckLength: 2,
      currentIndex: 0,
      drillRepIndex: 0,
      drillCount: 3,
      loopRound: 1,
    });
    expect(d1).toEqual({ nextIndex: 0, nextDrillRepIndex: 1, nextLoopRound: 1, sessionComplete: false });
    const d10 = pickNextQueuePosition({
      queueMode: 'drill',
      deckLength: 2,
      currentIndex: 0,
      drillRepIndex: 9,
      drillCount: 3,
      loopRound: 1,
    });
    expect(d10).toEqual({ nextIndex: 0, nextDrillRepIndex: 10, nextLoopRound: 1, sessionComplete: false });

    // 4. Scramble index rotation vs random avoidance
    expect(
      pickScrambleIndex({ queueMode: 'drill', poolSize: 3, prevIndex: 0, advance: true }),
    ).toBe(1);
    expect(
      pickScrambleIndex({ queueMode: 'loop', poolSize: 3, prevIndex: 2, advance: true }),
    ).toBe(0);
    for (const prev of [0, 1, 2]) {
      const randIdx = pickScrambleIndex({
        queueMode: 'random',
        poolSize: 3,
        prevIndex: prev,
        advance: true,
        rng: () => 0.4,
      });
      expect(randIdx).not.toBe(prev);
    }
  });

  it('builds exact ordered deck from saved directionalIds and round-trips trainingDecks in CFOP1 backup', async () => {
    const db = freshDb('backup');
    await useAppStore.getState().init(db);
    const core = await loadCoreSubsets();

    const tPerm = core.find((c) => c.subset === 'PLL' && /T perm/i.test(c.name))!;
    const f2l1 = core.find((c) => c.subset === 'F2L' && c.name === 'F2L 1')!;
    const ids = [`${tPerm.id}::0`, `${f2l1.id}::BL`, `${tPerm.id}::90`];

    const built = buildTrainingDeckFromIds({
      cases: core,
      prefs: [],
      srsCards: [],
      directionalIds: ids,
    });
    expect(built.map((b) => b.directionalId)).toEqual(ids);

    const now = Date.now();
    await saveTrainingDeck(db, {
      id: 'tdeck-test-1',
      name: 'PLL + F2L Back',
      directionalIds: ids,
      queueMode: 'drill',
      drillCount: 4,
      trainingMode: 'learn',
      createdAt: now,
      updatedAt: now,
    });

    const snap = await exportDatabaseSnapshot(db);
    expect(snap.data.trainingDecks).toHaveLength(1);
    const code = await encodeBackupCode(snap);
    const decoded = await decodeBackupCode(code);

    const db2 = freshDb('restored');
    const summary = await restoreBackupSnapshot(db2, decoded, 'replace');
    expect(summary.trainingDecks).toBe(1);

    const restoredDecks = await listTrainingDecks(db2);
    expect(restoredDecks).toHaveLength(1);
    expect(restoredDecks[0]?.name).toBe('PLL + F2L Back');
    expect(restoredDecks[0]?.queueMode).toBe('drill');
    expect(restoredDecks[0]?.drillCount).toBe(4);
    expect(restoredDecks[0]?.directionalIds).toEqual(ids);
  });

  it('creates a custom training session from Phiên của tôi tab and runs continuous Drill with live rep list, mean time, and manual case switch', async () => {
    const db = freshDb('ui-drill');
    await useAppStore.getState().init(db);

    render(<TrainingPage />);
    await waitFor(() => {
      expect(useTrainingStore.getState().allCases.length).toBeGreaterThan(100);
    });

    // Switch to "Phiên của tôi" tab in the 3-tab Training Hub
    fireEvent.click(screen.getByTestId('training-tab-decks'));

    // Open Create Custom Session modal
    fireEvent.click(screen.getByRole('button', { name: /tạo phiên tập mới/i }));
    const dialog = await screen.findByRole('dialog');
    const modal = within(dialog);
    const nameInput = modal.getByLabelText(/tên phiên tập/i);
    fireEvent.change(nameInput, { target: { value: 'PLL Drill Nhanh' } });

    // Select continuous Drill mode inside the modal
    fireEvent.click(modal.getByRole('button', { name: /^drill/i }));

    // Search for T perm and pick 0° and 90° (2 algorithms)
    const searchInput = modal.getByPlaceholderText(/tìm nhanh theo tên hoặc nhóm/i);
    fireEvent.change(searchInput, { target: { value: 'T perm' } });

    const deg0Btns = await modal.findAllByRole('button', { name: '0°' });
    const deg90Btns = await modal.findAllByRole('button', { name: '90°' });
    fireEvent.click(deg0Btns[0]!);
    fireEvent.click(deg90Btns[0]!);

    // Save & Launch immediately
    fireEvent.click(modal.getByRole('button', { name: /lưu & luyện ngay/i }));

    await waitFor(() => {
      expect(useTrainingStore.getState().sessionActive).toBe(true);
    });

    // Verify persisted in IndexedDB
    const persisted = await listTrainingDecks(db);
    expect(persisted).toHaveLength(1);
    expect(persisted[0]?.name).toBe('PLL Drill Nhanh');
    expect(persisted[0]?.directionalIds).toHaveLength(2);
    expect(persisted[0]?.queueMode).toBe('drill');

    // Verify ActiveDrillView displays custom deck name & live Drill History Panel
    expect(screen.getByText(/PLL Drill Nhanh/)).toBeTruthy();
    expect(screen.getByTestId('drill-history-panel')).toBeTruthy();

    // Execute 2 continuous Drill reps on the SAME fixed algorithm (T perm 0°)
    const runOneDrillRep = async (startTs: number, execStepMs: number) => {
      const store = useTrainingStore.getState();
      const item = store.deck[store.currentIndex]!;
      const setupAlg = store.repState!.activeSetupScramble;
      store.skipSetup();
      let facelets = applyAlg(SOLVED_FACELETS, setupAlg);
      const execTokens = parseAlg(expandToPhysicalOuterMoves(item.selectedMoves));
      let ts = startTs;
      for (const tok of execTokens) {
        const m = tok.amount === 2 ? `${tok.base}2` : tok.amount === 3 ? `${tok.base}'` : tok.base;
        facelets = applyMove(facelets, m);
        await useTrainingStore.getState().processCubeMove(m, facelets, ts);
        ts += execStepMs;
      }
    };

    const nowTs = Date.now();
    await runOneDrillRep(nowTs + 400, 60);
    await runOneDrillRep(nowTs + 3000, 50);

    // Must STILL remain on the exact same algorithm (index 0) with 2 logged reps & calculated mean!
    expect(useTrainingStore.getState().currentIndex).toBe(0);
    expect(screen.getByTestId('drill-rep-row-1')).toBeTruthy();
    expect(screen.getByTestId('drill-rep-row-2')).toBeTruthy();
    expect(screen.getByTestId('drill-mean-time').textContent).toMatch(/^\d+\.\d{2}s$/);
    expect(screen.getByTestId('drill-best-time').textContent).toMatch(/^\d+\.\d{2}s$/);

    // Only switches to another algorithm when user explicitly clicks "Qua công thức khác" or picks from Case Switcher!
    fireEvent.click(screen.getByTestId('case-switcher-btn'));
    const switcherMenu = screen.getByTestId('case-switcher-menu');
    fireEvent.click(within(switcherMenu).getByRole('button', { name: /90°/ }));
    expect(useTrainingStore.getState().currentIndex).toBe(1);
    expect(useTrainingStore.getState().sessionComplete).toBe(false);
  });
});
