import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  SOLVED_FACELETS,
  applyAlg,
  createScrambleTracker,
  mapAlgZ2,
  reconcileScrambleTrackerWithFacelets,
} from '../../src/modules/cube-engine';
import { MockGanCubeClient } from '../../src/modules/gan-ble';
import { createTrainerDb, type TrainerDb } from '../../src/modules/storage-backup';
import { useAppStore } from '../../src/stores/useAppStore';
import { useTrainingStore } from '../../src/features/training/useTrainingStore';

const dbs: TrainerDb[] = [];

function freshDb(name: string): TrainerDb {
  const db = createTrainerDb(`scramble-sync-${name}-${Date.now()}-${Math.random()}`);
  dbs.push(db);
  return db;
}

afterEach(async () => {
  useTrainingStore.getState().exitSession();
  await useAppStore.getState().disconnectSmartCube();
  useAppStore.getState().resetPlaygroundState();
  while (dbs.length > 0) {
    const db = dbs.pop();
    if (db) {
      db.close();
      await db.delete();
    }
  }
});

describe('cube-state to scramble reconciliation (reconnect, packet loss, route switch, history)', () => {
  it('reconcileScrambleTrackerWithFacelets detects full match, mid-scramble prefix, double-move half-turn, and solved reset', () => {
    const scramble = "B' L R F2 R B2 U2";
    const fresh = createScrambleTracker(scramble);

    // 1. Exact scrambled state -> immediately completed with zero recovery moves
    const fullTarget = applyAlg(SOLVED_FACELETS, scramble);
    const syncedFull = reconcileScrambleTrackerWithFacelets(fresh, fullTarget);
    expect(syncedFull.completed).toBe(true);
    expect(syncedFull.tokenIdx).toBe(fresh.tokens.length);
    expect(syncedFull.recoveryMoves).toEqual([]);

    // 2. Mid-scramble prefix after B' L R -> snaps cleanly to tokenIdx 3
    const midState = applyAlg(SOLVED_FACELETS, "B' L R");
    const syncedMid = reconcileScrambleTrackerWithFacelets(fresh, midState);
    expect(syncedMid.completed).toBe(false);
    expect(syncedMid.tokenIdx).toBe(3);
    expect(syncedMid.recoveryMoves).toEqual([]);

    // 3. Half-turn on F2 (B' L R F) -> snaps cleanly to tokenIdx 3 with halfTurnPending = true
    const halfState = applyAlg(SOLVED_FACELETS, "B' L R F");
    const syncedHalf = reconcileScrambleTrackerWithFacelets(fresh, halfState);
    expect(syncedHalf.completed).toBe(false);
    expect(syncedHalf.tokenIdx).toBe(3);
    expect(syncedHalf.halfTurnPending).toBe(true);

    // 4. Solved state resets a completed tracker back to step 0
    const resetSolved = reconcileScrambleTrackerWithFacelets(syncedFull, SOLVED_FACELETS);
    expect(resetSolved.completed).toBe(false);
    expect(resetSolved.tokenIdx).toBe(0);
  });

  it('automatically marks Playground scramble ready on BLE FACELETS reconnect, route switch, and scramble history navigation', async () => {
    const db = freshDb('playground');
    await useAppStore.getState().init(db);
    await useAppStore.getState().connectSmartCube(true);
    const mock = useAppStore.getState().client as MockGanCubeClient;

    const scramble = "B' L R F2 R B2 U2 R U2 B2 R D2";
    useAppStore.getState().setScramble(scramble);
    expect(useAppStore.getState().timerPhase).toBe('idle');
    expect(useAppStore.getState().scrambleCompleted).toBe(false);

    // 1. Reconnect / BLE FACELETS snapshot matching exact scramble -> immediately flips to ready!
    const exactScrambled = applyAlg(SOLVED_FACELETS, scramble);
    mock.setFacelets(exactScrambled);
    expect(useAppStore.getState().scrambleCompleted).toBe(true);
    expect(useAppStore.getState().scrambleTracker.completed).toBe(true);
    expect(useAppStore.getState().timerPhase).toBe('ready');

    // 2. Switching route to Training/Data and back to Playground preserves ready status!
    useAppStore.getState().setRoute('training');
    useAppStore.getState().setRoute('playground');
    expect(useAppStore.getState().scrambleCompleted).toBe(true);
    expect(useAppStore.getState().timerPhase).toBe('ready');

    // 3. Stepping forward (nextScramble) then back (prevScramble) re-detects exact scramble match!
    await useAppStore.getState().nextScramble();
    expect(useAppStore.getState().scrambleCompleted).toBe(false);
    expect(useAppStore.getState().timerPhase).toBe('idle');

    useAppStore.getState().prevScramble();
    expect(useAppStore.getState().scramble).toBe(scramble);
    expect(useAppStore.getState().scrambleCompleted).toBe(true);
    expect(useAppStore.getState().timerPhase).toBe('ready');

    // 4. Mid-scramble BLE packet loss self-heals when FACELETS snapshot arrives
    await mock.resetCube();
    expect(useAppStore.getState().timerPhase).toBe('idle');
    expect(useAppStore.getState().scrambleProgressIdx).toBe(0);

    // Simulate user turning B' then BLE drops L & R, then receives F (from F2, which interferes with L/R) -> red error appears
    mock.emitQuarterMove('B', -1, 1000);
    expect(useAppStore.getState().scrambleProgressIdx).toBe(1);
    mock.emitQuarterMove('F', 1, 1100);
    expect(useAppStore.getState().scrambleTracker.recoveryMoves.length).toBeGreaterThan(0);

    // Hardware FACELETS snapshot arrives with true state (B' L R F2) -> heals cleanly to index 4!
    mock.setFacelets(applyAlg(SOLVED_FACELETS, "B' L R F2"));
    expect(useAppStore.getState().scrambleTracker.recoveryMoves).toEqual([]);
    expect(useAppStore.getState().scrambleProgressIdx).toBe(4);

    // SyncCubeModal confirmation with already-scrambled cube -> immediately ready!
    useAppStore.getState().setSyncModalOpen(true);
    mock.setFacelets(exactScrambled);
    useAppStore.getState().confirmSyncCorrect();
    expect(useAppStore.getState().syncModalOpen).toBe(false);
    expect(useAppStore.getState().scrambleCompleted).toBe(true);
    expect(useAppStore.getState().timerPhase).toBe('ready');
  });

  it('reconciles Training setup phase immediately when BLE FACELETS snapshot matches setup target', async () => {
    const db = freshDb('training');
    await useAppStore.getState().init(db);
    await useAppStore.getState().connectSmartCube(true);
    const mock = useAppStore.getState().client as MockGanCubeClient;

    useAppStore.getState().setRoute('training');
    await useTrainingStore.getState().hydrate();
    await useTrainingStore.getState().startSession({ source: 'subset', subsets: ['PLL'], limit: 1 }, 'learn');

    const initialRep = useTrainingStore.getState().repState!;
    expect(initialRep.phase).toBe('setup');

    // Physical GAN i4 sends FACELETS snapshot already matching setup scramble (in physical z2 frame!)
    const physicalSetupFacelets = applyAlg(SOLVED_FACELETS, mapAlgZ2(initialRep.activeSetupScramble));
    mock.setFacelets(physicalSetupFacelets);

    const syncedRep = useTrainingStore.getState().repState!;
    expect(syncedRep.setup.completed).toBe(true);
    expect(syncedRep.phase).toBe('ready');
  });
});
