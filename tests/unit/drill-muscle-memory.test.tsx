import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import {
  SOLVED_FACELETS,
  applyAlg,
  expandToPhysicalOuterMoves,
  mapAlgZ2,
  parseAlg,
} from '../../src/modules/cube-engine';
import { loadCoreSubsets } from '../../src/modules/alg-catalog';
import {
  DrillSequenceTracker,
  buildTrainingDeckFromIds,
} from '../../src/modules/srs-training';
import { createTrainerDb, type TrainerDb } from '../../src/modules/storage-backup';
import { useAppStore } from '../../src/stores/useAppStore';
import { useTrainingStore } from '../../src/features/training/useTrainingStore';
import { ActiveDrillView } from '../../src/features/training/ActiveDrillView';

const dbs: TrainerDb[] = [];

function freshDb(name: string): TrainerDb {
  const db = createTrainerDb(`drill-mm-${name}-${Date.now()}-${Math.random()}`);
  dbs.push(db);
  return db;
}

afterEach(async () => {
  cleanup();
  useTrainingStore.getState().exitSession();
  await useAppStore.getState().disconnectSmartCube();
  while (dbs.length > 0) {
    const db = dbs.pop();
    if (db) {
      db.close();
      await db.delete();
    }
  }
});

describe('DrillSequenceTracker: state-agnostic muscle-memory drill engine', () => {
  it('tracks continuous reps with pure execution timing (ignoring 15s pause between reps) and accepts both X2 and X2-prime', () => {
    // T perm: R U R' U' R' F R2 U' R' U' R U R' F'
    const tracker = new DrillSequenceTracker("R U R' U' R' F R2 U' R' U' R U R' F'", 14);

    // Rep 1 using clockwise R2 (R R)
    const rep1Moves = ['R', 'U', "R'", "U'", "R'", 'F', 'R', 'R', "U'", "R'", "U'", 'R', 'U', "R'", "F'"];
    let ts = 1_000;
    let rep1 = null;
    for (const m of rep1Moves) {
      const res = tracker.pushMove(m, ts);
      if (res.completedRep) rep1 = res.completedRep;
      ts += 60;
    }
    expect(rep1).not.toBeNull();
    // 14 gaps * 60ms = 840ms pure execution
    expect(rep1!.executionMs).toBe(840);
    expect(rep1!.stm).toBe(14);

    // Pause 15 FULL SECONDS, add a stray AUF 'U', then execute Rep 2 using CCW R2' (R' R')!
    ts += 15_000;
    expect(tracker.pushMove('U', ts).completedRep).toBeNull();
    ts += 500;

    const rep2Moves = ['R', 'U', "R'", "U'", "R'", 'F', "R'", "R'", "U'", "R'", "U'", 'R', 'U', "R'", "F'"];
    let rep2 = null;
    for (const m of rep2Moves) {
      const res = tracker.pushMove(m, ts);
      if (res.completedRep) rep2 = res.completedRep;
      ts += 50;
    }
    expect(rep2).not.toBeNull();
    // Must be ONLY pure execution (14 * 50ms = 700ms) — ZERO 15s pause leaked!
    expect(rep2!.executionMs).toBe(700);
  });

  it('matches M-slice and wide-move algorithms regardless of opposite-face arrival order', () => {
    // H perm: M2 U M2 U2 M2 U M2
    // On a real GAN i4 core, M2 flips the core x2 so the U turns after odd M2s emit physical 'D'!
    const hPerm = new DrillSequenceTracker('M2 U M2 U2 M2 U M2', 7);
    const hStream = [
      'L', 'R', 'L', 'R', // M2 interleaved (core -> x2, top is now D)
      'D',                // U in user's hands = physical D
      "R'", "R'", 'L', 'L', // M2 with R2' then L2 (core -> identity, top is U)
      "U'", "U'",         // U2'
      'R', 'L', 'R', 'L', // M2 reversed order (core -> x2, top is D)
      'D',                // U in user's hands = physical D
      "L'", "R'", "L'", "R'", // M2 both CCW (core -> identity)
    ];
    let ts = 5_000;
    let completed = null;
    for (const m of hStream) {
      const res = hPerm.pushMove(m, ts);
      if (res.completedRep) completed = res.completedRep;
      ts += 40;
    }
    expect(completed).not.toBeNull();
    expect(completed!.stm).toBe(7);

    // OLL 57 with M' and wide r': R U R' U' M' U R U' r'
    const oll57 = new DrillSequenceTracker("R U R' U' M' U R U' r'", 9);
    // Physical outer moves from identity frame:
    // R, U, R', U', M' (L + R' in either order, core rotates x), then U->F, R->R, U'->F', r'->L'
    const oll57Stream = ['R', 'U', "R'", "U'", "R'", 'L', 'F', 'R', "F'", "L'"];
    let ts2 = 10_000;
    let oll57Done = null;
    for (const m of oll57Stream) {
      const res = oll57.pushMove(m, ts2);
      if (res.completedRep) oll57Done = res.completedRep;
      ts2 += 55;
    }
    expect(oll57Done).not.toBeNull();
    expect(oll57Done!.executionMs).toBe(9 * 55);
  });

  it('recovers seamlessly from mid-alg slips and works across rotated holds (White-top or Yellow-top)', () => {
    const tracker = new DrillSequenceTracker("R U R' U'", 4);
    let ts = 1_000;
    // Slip after 2 moves (R, U, F -> fail!), then immediately execute in z2 hold (L, D, L', D')!
    expect(tracker.pushMove('R', ts).completedRep).toBeNull();
    ts += 60;
    expect(tracker.pushMove('U', ts).completedRep).toBeNull();
    ts += 60;
    expect(tracker.pushMove('F', ts).completedRep).toBeNull();
    ts += 300;

    // Clean restart in Yellow-top physical z2 hold
    const z2Moves = ['L', 'D', "L'", "D'"];
    let done = null;
    for (const m of z2Moves) {
      const res = tracker.pushMove(m, ts);
      if (res.completedRep) done = res.completedRep;
      ts += 50;
    }
    expect(done).not.toBeNull();
    expect(done!.executionMs).toBe(150);
  });

  it('renders Drill mode without setup scramble and logs 3 consecutive reps from ANY scrambled state with 0ms recognition', async () => {
    const db = freshDb('ui-muscle-memory');
    await useAppStore.getState().init(db);

    const cases = await loadCoreSubsets();
    const oll47 = cases.find((c) => c.subset === 'OLL' && c.name === 'OLL 47')!;
    const deck = buildTrainingDeckFromIds({
      cases,
      directionalIds: [`${oll47.id}::270`],
      prefs: [],
      srsCards: [],
    });
    expect(deck).toHaveLength(1);

    useTrainingStore.getState().startDirectDeck(deck, 'auto', { queueMode: 'drill' });
    render(<ActiveDrillView />);

    // Must NOT show a setup scramble guide in Muscle-Memory Drill mode!
    expect(screen.queryByTestId('setup-guide')).toBeNull();
    expect(screen.getByTestId('drill-formula-strip')).toBeTruthy();

    // Case recognition diagram is integrated inside the right Drill History panel
    const panel = screen.getByTestId('drill-history-panel');
    const preview = within(panel).getByTestId('training-case-preview');
    expect(preview.querySelector('svg')).toBeTruthy();

    // Spam 3 consecutive reps on an ARBITRARILY SCRAMBLED cube (never solved, never setup!)
    const item = useTrainingStore.getState().deck[0]!;
    const physAlg = mapAlgZ2(expandToPhysicalOuterMoves(item.selectedMoves));
    const tokens = parseAlg(physAlg);
    const quarterMoves: string[] = [];
    for (const t of tokens) {
      if (t.amount === 2) {
        quarterMoves.push(t.base, t.base);
      } else {
        quarterMoves.push(t.amount === 3 ? `${t.base}'` : t.base);
      }
    }

    const arbitraryScrambled = applyAlg(SOLVED_FACELETS, "R U F' D2 L B'");
    let ts = 100_000;
    for (let rep = 1; rep <= 3; rep++) {
      // Wait 10 seconds between reps to prove pause NEVER leaks into rep time!
      ts += 10_000;
      for (const m of quarterMoves) {
        await useTrainingStore.getState().processPhysicalCubeMove(m, arbitraryScrambled, ts, ts);
        ts += 60;
      }
    }

    await waitFor(() => {
      expect(screen.getByTestId('drill-rep-row-1')).toBeTruthy();
      expect(screen.getByTestId('drill-rep-row-2')).toBeTruthy();
      expect(screen.getByTestId('drill-rep-row-3')).toBeTruthy();
    });

    const reps = useTrainingStore.getState().drillRepsByCase[item.directionalId]!;
    expect(reps).toHaveLength(3);
    for (const r of reps) {
      expect(r.recognitionMs).toBe(0);
      expect(r.executionMs).toBe((quarterMoves.length - 1) * 60);
      expect(r.totalMs).toBe(r.executionMs);
      expect(r.tps).toBeGreaterThan(5);
    }
  });
});
