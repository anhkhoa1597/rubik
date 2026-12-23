import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SOLVED_FACELETS,
  applyAlg,
  applyMove,
  collapsePhysicalMoves,
  expandToPhysicalOuterMoves,
  isSolved,
  mapAlgZ2,
  mapMoveZ2,
  relabelFaceletsZ2,
} from '../../src/modules/cube-engine';
import {
  buildCaseLookupIndex,
  loadCoreSubsets,
  resolveDirectionalCase,
} from '../../src/modules/alg-catalog';
import { isEquivalentExecutedAlg, splitCfopPhases } from '../../src/modules/cfop-analyzer';
import { SetupTracker, TrainingRepController } from '../../src/modules/srs-training';
import { createTrainerDb, type TrainerDb } from '../../src/modules/storage-backup';
import {
  GAN_Z2_QUAT,
  MockGanCubeClient,
  SCREEN_Z2_QUAT,
  computeRelativeQuaternion,
  ganToScreenQuaternion,
  invertQuaternion,
  multiplyQuaternions,
} from '../../src/modules/gan-ble';
import { useAppStore } from '../../src/stores/useAppStore';
import { useTrainingStore } from '../../src/features/training/useTrainingStore';

const testDbs: TrainerDb[] = [];
afterEach(async () => {
  useTrainingStore.getState().exitSession();
  await useAppStore.getState().disconnectSmartCube();
  while (testDbs.length > 0) {
    const db = testDbs.pop();
    if (db) {
      db.close();
      await db.delete();
    }
  }
});

describe('Real-world GAN i4 bugfix regressions (4 user screenshots)', () => {
  it('sanitizes mixed-clock / missed-move timestamp jumps so OLL never reports 1.79 billion seconds', async () => {
    const core = await loadCoreSubsets();
    const lookupIndex = buildCaseLookupIndex(core);
    const scramble = "R U R' U'";
    // Simulate a missed-move timestamp jump from performance.now (~50_000) to Date.now (~1_797_907_170_580)
    const moves = [
      { move: 'U', timestampMs: 50_000 },
      { move: 'R', timestampMs: 50_150 },
      { move: "U'", timestampMs: 1_797_907_170_580 }, // mixed-clock jump!
      { move: "R'", timestampMs: 50_450 },
    ];

    const split = splitCfopPhases({
      scramble,
      moves,
      crossColorMode: 'dual',
      lookupIndex,
    });

    expect(split.totalDurationMs).toBeLessThan(10_000);
    for (const p of split.phases) {
      expect(p.durationMs).toBeLessThan(10_000);
    }
    expect(split.fluencyPct).toBeGreaterThanOrEqual(50);
  });

  it('produces finger-friendly AUF algs and 100% pure outer-face GAN i4 setups for Aa perm 270°, Ua perm 180°, and OLL 34 270°', async () => {
    const core = await loadCoreSubsets();
    const aa = core.find((c) => c.subset === 'PLL' && c.name === 'Aa perm')!;
    const ua = core.find((c) => c.subset === 'PLL' && c.name === 'Ua perm')!;
    const oll34 = core.find((c) => c.subset === 'OLL' && c.name === 'OLL 34')!;

    const aa270 = resolveDirectionalCase(aa, '270');
    const ua180 = resolveDirectionalCase(ua, '180');
    const oll34_270 = resolveDirectionalCase(oll34, '270');

    // No cursed z' B' D2 or r B r' b' S' rotated algorithms!
    expect(aa270.variants[0]!.moves).not.toContain("z'");
    expect(aa270.variants[0]!.moves).toContain("x R' U R' D2");
    expect(oll34_270.variants[0]!.moves).not.toContain("S'");
    expect(oll34_270.variants[0]!.moves).toContain("f R f' U' r' U' R U M'");

    // Every setup must contain ONLY pure outer faces (U/R/F/D/L/B) — zero x/y/z/M/E/S/r/u/f!
    const pureOuterRegex = /^([URFDLB]['2]?(\s+|$))+$/;
    expect(aa270.setup).toMatch(pureOuterRegex);
    expect(ua180.setup).toMatch(pureOuterRegex);
    expect(oll34_270.setup).toMatch(pureOuterRegex);

    // Ua perm 180° picks its super-clean pure RU setup (zero M slices!)
    expect(ua180.setup).not.toContain('M');
    expect(isSolved(applyAlg(applyAlg(SOLVED_FACELETS, aa270.setup), aa270.variants[0]!.moves))).toBe(true);
    expect(isSolved(applyAlg(applyAlg(SOLVED_FACELETS, ua180.setup), ua180.variants[0]!.moves))).toBe(true);
    expect(isSolved(applyAlg(applyAlg(SOLVED_FACELETS, oll34_270.setup), oll34_270.variants[0]!.moves))).toBe(true);
  });

  it('SetupTracker expands non-outer setups cleanly, collapses R2/D2 display, and supports Undo + opposite-face commutativity', () => {
    const tracker = new SetupTracker("x R2 D2 R U R' D2 R U' R x'");
    const initial = tracker.getSnapshot();
    // No x / z' in remainingSetupMoves; R2/F2/B2 stay collapsed instead of R R / F F!
    expect(initial.remainingSetupMoves.join(' ')).not.toMatch(/[xyzMESurfdlb]/);
    expect(initial.remainingSetupMoves.some((m) => m.endsWith('2'))).toBe(true);

    // Clean undo during setup produces ZERO yellow recovery moves
    const st = new SetupTracker('R2 L2 U');
    let f = applyMove(SOLVED_FACELETS, 'R');
    st.pushMove('R', f);
    f = applyMove(f, "R'");
    const afterUndo = st.pushMove("R'", f);
    expect(afterUndo.recoveryMoves).toEqual([]);

    // Opposite-face commutativity: doing L before R when R2 L2 is expected produces ZERO yellow recovery!
    f = applyMove(f, 'L');
    const afterCommute = st.pushMove('L', f);
    expect(afterCommute.recoveryMoves).toEqual([]);
  });

  it('collapses GAN i4 quarter turns & physical M2 slice streams cleanly for Reconstruction and Habit matching', () => {
    // Real Cross moves from user Screenshot 1: R R L' L' F' B' D L' D D
    const crossSpans = collapsePhysicalMoves(
      ['R', 'R', "L'", "L'", "F'", "B'", 'D', "L'", 'D', 'D'],
      { timestampsMs: [0, 80, 420, 500, 700, 900, 1100, 1300, 1500, 1580] },
    );
    expect(crossSpans.map((s) => s.move).join(' ')).toBe("R2 L2 F' B' D L' D2");

    // Two independent opposite-side Cross turns 80ms apart MUST stay `L R'` (NOT misclassified as M'!)
    const fastCrossNoGyro = collapsePhysicalMoves(['L', "R'", 'F'], {
      timestampsMs: [1000, 1080, 1320],
    });
    expect(fastCrossNoGyro.map((s) => s.move).join(' ')).toBe("L R' F");

    // Even simultaneous 25ms two-hand turns MUST stay `L R'` when gyro proves core stayed steady (~4°)!
    const steadyGyro = [
      { tMs: 0, q: [0, 0, 0, 1] as const },
      { tMs: 40, q: [0.02, 0, 0, 0.9998] as const },
      { tMs: 120, q: [0.03, 0, 0, 0.9995] as const },
    ];
    const simultaneousTwoHand = collapsePhysicalMoves(['L', "R'", 'F'], {
      timestampsMs: [1000, 1025, 1300],
      gyroFrames: steadyGyro,
      solveStartTimestampMs: 1000,
    });
    expect(simultaneousTwoHand.map((s) => s.move).join(' ')).toBe("L R' F");

    // True M' slice move WITH ~90° core gyro rotation cleanly collapses to `M'` even with 80ms BLE stagger!
    const s90 = Math.SQRT1_2;
    const sliceGyro = [
      { tMs: 0, q: [0, 0, 0, 1] as const },
      { tMs: 90, q: [s90, 0, 0, s90] as const },
      { tMs: 180, q: [s90, 0, 0, s90] as const },
    ];
    const trueMPrime = collapsePhysicalMoves(['L', "R'", 'F'], {
      timestampsMs: [1000, 1080, 1350],
      gyroFrames: sliceGyro,
      solveStartTimestampMs: 1000,
    });
    expect(trueMPrime.map((s) => s.move).join(' ')).toBe("M' U");

    // Real H-perm moves from user Screenshot 1: L' R R L' D L' R R L' U U L' R R L' D L' R R L' U U
    const rawHPerm = [
      "L'", 'R', 'R', "L'", 'D',
      "L'", 'R', 'R', "L'", 'U', 'U',
      "L'", 'R', 'R', "L'", 'D',
      "L'", 'R', 'R', "L'", 'U', 'U',
    ];
    const hSpans = collapsePhysicalMoves(rawHPerm);
    expect(hSpans.map((s) => s.move).join(' ')).toBe('M2 U M2 U2 M2 U M2 U2');

    // Habit equivalence recognizes physical GAN i4 M2 H-perm as matching saved `M2 U' M2 U2 M2 U' M2` (same 7 STM!)
    expect(isEquivalentExecutedAlg(rawHPerm, "M2 U' M2 U2 M2 U' M2")).toBe(true);
  });

  it('TrainingRepController completes OLL drills when user solves OLL with an alternate OLL variant (different PLL)', async () => {
    const core = await loadCoreSubsets();
    const oll34 = core.find((c) => c.subset === 'OLL' && c.name === 'OLL 34')!;
    const resolved0 = resolveDirectionalCase(oll34, '0');
    const primaryMoves = resolved0.variants[0]!.moves; // f R f' U' r' U' R U M'
    const altMoves = resolved0.variants[1]!.moves; // R U R2 U' R' F R U R U' F'

    const ctrl = new TrainingRepController({
      directionalCase: resolved0,
      targetAlgMoves: primaryMoves,
      targetExecMs: 1500,
      stage: 'learn',
      strictAlgMode: false,
      randomAuf: '',
      initialFacelets: applyAlg(SOLVED_FACELETS, resolved0.setup),
    });

    expect(ctrl.getState().phase).toBe('ready');

    // Find the AUF angle at which the alternate OLL 34 alg orients U on this setup
    // (proving TrainingRepController finishes OLL even when the alternate alg leaves a different PLL!)
    const baseState = applyAlg(SOLVED_FACELETS, resolved0.setup);
    const aufPrefix = ['', 'U', "U'", 'U2'].find((auf) => {
      const end = applyAlg(applyAlg(baseState, auf), altMoves);
      return end.slice(0, 9) === 'UUUUUUUUU';
    });
    expect(aufPrefix).toBeDefined();

    let facelets = baseState;
    const outerAlt = expandToPhysicalOuterMoves(`${aufPrefix} ${altMoves}`).split(' ');
    let ts = 2000;
    for (const m of outerAlt) {
      facelets = applyMove(facelets, m);
      ctrl.handleMove(m, facelets, ts);
      ts += 80;
    }

    expect(isSolved(facelets)).toBe(false); // Different PLL permutation!
    expect(ctrl.getState().phase).toBe('result'); // Yet OLL rep still completes cleanly!
  });

  it('maps physical GAN i4 White-top moves via z2 into White-bottom / Yellow-top / Green-front CFOP Training cleanly', async () => {
    // Mathematical conjugation invariant: relabelFaceletsZ2(SOLVED * mapAlgZ2(alg)) === SOLVED * alg
    const sampleAlg = "R2 U R U R' U' R' U' R' U R'";
    const physState = applyAlg(SOLVED_FACELETS, mapAlgZ2(sampleAlg));
    expect(relabelFaceletsZ2(physState)).toBe(applyAlg(SOLVED_FACELETS, sampleAlg));
    // Verify bottom White face (GAN U = indices 0..8) stayed 100% solved on physical cube!
    expect(physState.slice(0, 9)).toBe('UUUUUUUUU');

    // End-to-end physical GAN i4 Training rep with White-bottom / Yellow-top / Green-front
    const db = createTrainerDb(`z2-train-${Date.now()}-${Math.random()}`);
    testDbs.push(db);
    await useAppStore.getState().init(db);
    await useAppStore.getState().connectSmartCube(true);
    useAppStore.getState().setRoute('training');
    await useTrainingStore.getState().hydrate();

    const core = await loadCoreSubsets();
    const ua = core.find((c) => c.subset === 'PLL' && c.name === 'Ua perm')!;
    const ua0 = resolveDirectionalCase(ua, '0');
    useTrainingStore.getState().startDirectDeck([
      {
        directionalId: ua0.directionalId,
        caseId: ua0.caseId,
        direction: ua0.direction,
        directionalCase: ua0,
        selectedMoves: ua0.variants[0]!.moves,
        selectedTriggers: ua0.variants[0]!.triggers,
        selectedStm: ua0.variants[0]!.stm,
        starred: false,
        habitFlagged: false,
        habitDriftCount: 0,
        stage: 'learn',
        dueAt: Date.now(),
        medianExecMs: null,
        srsCard: null,
      },
    ], 'learn');

    // User holds White on bottom, Yellow on top, Green in front and executes the setup moves on GAN i4
    const physSetupMoves = mapAlgZ2(ua0.setup).split(' ');
    let physFacelets = SOLVED_FACELETS;
    let ts = 1000;
    for (const m of physSetupMoves) {
      physFacelets = applyMove(physFacelets, m);
      await useTrainingStore.getState().processPhysicalCubeMove(m, physFacelets, ts);
      ts += 80;
    }
    expect(useTrainingStore.getState().repState?.phase).toBe('ready');

    // User executes `M2 U M U2 M' U M2` on physical cube held White-bottom / Yellow-top!
    const physExecMoves = mapAlgZ2(expandToPhysicalOuterMoves(ua0.variants[0]!.moves)).split(' ');
    for (const m of physExecMoves) {
      physFacelets = applyMove(physFacelets, m);
      await useTrainingStore.getState().processPhysicalCubeMove(m, physFacelets, ts);
      ts += 80;
    }
    expect(useTrainingStore.getState().repState?.phase).toBe('result');
  });

  it('auto-resets Playground when navigating to Training and resets Training + Playground when navigating back', async () => {
    const db = createTrainerDb(`route-reset-${Date.now()}-${Math.random()}`);
    testDbs.push(db);
    await useAppStore.getState().init(db);

    // Dirty Playground state (mid-solve / mid-scramble)
    useAppStore.getState().setRoute('playground');
    useAppStore.getState().startTimerNow(false);
    expect(useAppStore.getState().timerPhase).toBe('solving');

    // Switch Playground -> Training -> Playground must be reset cleanly to idle
    useAppStore.getState().setRoute('training');
    expect(useAppStore.getState().timerPhase).toBe('idle');
    expect(useAppStore.getState().scrambleProgressIdx).toBe(0);
    expect(useAppStore.getState().postSolveSuggestions).toEqual([]);

    // Start an active Training session, then switch back to Playground -> Training session resets too!
    await useTrainingStore.getState().startSession({ source: 'subset', subsets: ['PLL'], limit: 2 }, 'learn');
    expect(useTrainingStore.getState().sessionActive).toBe(true);

    useAppStore.getState().setRoute('playground');
    expect(useTrainingStore.getState().sessionActive).toBe(false);
    expect(useTrainingStore.getState().controller).toBeNull();
    expect(useAppStore.getState().timerPhase).toBe('idle');
  });

  it('U8 (Reset Gyro) and D8 (Reset Cube) require 8 turns, settle cleanly with ZERO red recovery, and SyncCubeModal uses U4/D4', async () => {
    const db = createTrainerDb(`u8-d8-gesture-${Date.now()}-${Math.random()}`);
    testDbs.push(db);
    await useAppStore.getState().init(db);
    await useAppStore.getState().connectSmartCube(true);
    useAppStore.getState().setScramble("R2 F' D L2 U");

    const mock = useAppStore.getState().client as MockGanCubeClient;
    const t0 = Date.now();

    // 4 rapid U turns must NOT trigger Reset Gyro anymore!
    for (let i = 0; i < 4; i++) {
      mock.emitQuarterMove('U', 1, t0 + i * 90);
    }
    expect(useAppStore.getState().gyroStraightFront).toBe(false);
    expect(useAppStore.getState().scrambleTracker.recoveryMoves).toEqual([]);

    // Continuing to 8 rapid U turns -> triggers U8 (RESET_GYRO) with ZERO lingering red recovery!
    for (let i = 4; i < 7; i++) {
      mock.emitQuarterMove('U', 1, t0 + i * 90);
    }
    expect(useAppStore.getState().scrambleTracker.recoveryMoves).toEqual(['U']);
    mock.emitQuarterMove('U', 1, t0 + 7 * 90);

    const afterFromSolved = useAppStore.getState();
    expect(afterFromSolved.gyroStraightFront).toBe(true);
    expect(afterFromSolved.scrambleTracker.recoveryMoves).toEqual([]);
    expect(afterFromSolved.scrambleProgressIdx).toBe(0);

    // Also test U8 mid-scramble (after doing R2): must preserve R2 progress with ZERO red recovery!
    mock.emitQuarterMove('R', 1, t0 + 2500);
    mock.emitQuarterMove('R', 1, t0 + 2600);
    expect(useAppStore.getState().scrambleProgressIdx).toBe(1);

    for (let i = 0; i < 8; i++) {
      mock.emitQuarterMove('U', 1, t0 + 2900 + i * 90);
    }
    const afterMidScramble = useAppStore.getState();
    expect(afterMidScramble.scrambleTracker.recoveryMoves).toEqual([]);
    expect(afterMidScramble.scrambleProgressIdx).toBe(1);

    // Counter-clockwise 8× U' ALSO triggers U8 (RESET_GYRO) with ZERO lingering red recovery & preserves R2 progress!
    const scrambleBeforeCcw = useAppStore.getState().scramble;
    useAppStore.setState({ gyroStraightFront: false });
    for (let i = 0; i < 8; i++) {
      mock.emitQuarterMove('U', -1, t0 + 5000 + i * 90);
    }
    expect(useAppStore.getState().scramble).toBe(scrambleBeforeCcw);
    expect(useAppStore.getState().gyroStraightFront).toBe(true);
    expect(useAppStore.getState().scrambleTracker.recoveryMoves).toEqual([]);
    expect(useAppStore.getState().scrambleProgressIdx).toBe(1);

    // SyncCubeModal: 4× U' confirms [U4] and closes sync modal; 4× D' resets cube [D4] and closes sync modal!
    useAppStore.getState().setSyncModalOpen(true);
    for (let i = 0; i < 4; i++) {
      mock.emitQuarterMove('U', -1, t0 + 7500 + i * 90);
    }
    expect(useAppStore.getState().syncModalOpen).toBe(false);

    useAppStore.getState().setSyncModalOpen(true);
    for (let i = 0; i < 4; i++) {
      mock.emitQuarterMove('D', -1, t0 + 9500 + i * 90);
    }
    await new Promise((r) => setTimeout(r, 10));
    expect(useAppStore.getState().syncModalOpen).toBe(false);
    expect(useAppStore.getState().facelets).toBe(SOLVED_FACELETS);
  });

  it('keeps timerStartHostMs in performance.now() domain when a Date.now() GAN i4 move starts a solve', async () => {
    const db = createTrainerDb(`timer-clock-${Date.now()}-${Math.random()}`);
    testDbs.push(db);
    await useAppStore.getState().init(db);
    await useAppStore.getState().connectSmartCube(true);
    useAppStore.getState().setScramble('R');

    const mock = useAppStore.getState().client as MockGanCubeClient;
    const epochNow = Date.now();
    // Complete 1-move scramble -> timerPhase becomes 'ready'
    mock.emitQuarterMove('R', 1, epochNow);
    expect(useAppStore.getState().timerPhase).toBe('ready');

    // First solving move arrives with Date.now() (~1.7e12) hostTimestampMs -> timerPhase becomes 'solving'
    const perfBefore = performance.now();
    mock.emitQuarterMove('U', 1, epochNow + 500);
    const perfAfter = performance.now();

    const state = useAppStore.getState();
    expect(state.timerPhase).toBe('solving');
    expect(state.timerStartHostMs).not.toBeNull();
    // Must be anchored in performance.now() (~ms since boot), NEVER Date.now() (~1.7e12)
    expect(state.timerStartHostMs!).toBeGreaterThanOrEqual(perfBefore - 5);
    expect(state.timerStartHostMs!).toBeLessThanOrEqual(perfAfter + 5);
    expect(performance.now() - state.timerStartHostMs!).toBeGreaterThanOrEqual(0);
    expect(performance.now() - state.timerStartHostMs!).toBeLessThan(1000);

    // Wait briefly and verify live elapsed time grows strictly > 0 (not frozen at 0.00!)
    await new Promise((r) => setTimeout(r, 35));
    expect(performance.now() - state.timerStartHostMs!).toBeGreaterThan(20);
  });

  it('auto-resets Playground scramble and Training setup cleanly to initial state whenever the cube becomes solved', async () => {
    const db = createTrainerDb(`solved-reset-${Date.now()}-${Math.random()}`);
    testDbs.push(db);
    await useAppStore.getState().init(db);
    await useAppStore.getState().connectSmartCube(true);
    useAppStore.getState().setScramble("R2 F' D L2 U");

    const mock = useAppStore.getState().client as MockGanCubeClient;
    const t0 = Date.now();

    // 1. Playground: make wrong moves (F U) so red recovery appears, then solve the cube back via a different path / FACELETS sync
    mock.emitQuarterMove('F', 1, t0);
    mock.emitQuarterMove('U', 1, t0 + 100);
    expect(useAppStore.getState().scrambleTracker.recoveryMoves.length).toBeGreaterThan(0);

    // Solve cube back by undoing via U' F' (or any sequence ending in solved state!) -> must snap cleanly to step 0
    mock.emitQuarterMove('U', -1, t0 + 200);
    mock.emitQuarterMove('F', -1, t0 + 300);
    expect(useAppStore.getState().scrambleTracker.recoveryMoves).toEqual([]);
    expect(useAppStore.getState().scrambleTracker.tokenIdx).toBe(0);
    expect(useAppStore.getState().scrambleCompleted).toBe(false);

    // Also test Playground reset when FACELETS sync reports solved while showing red recovery error
    mock.emitQuarterMove('B', 1, t0 + 500);
    expect(useAppStore.getState().scrambleTracker.recoveryMoves).toEqual(["B'"]);
    mock.setFacelets(SOLVED_FACELETS);
    expect(useAppStore.getState().scrambleTracker.recoveryMoves).toEqual([]);
    expect(useAppStore.getState().scrambleTracker.tokenIdx).toBe(0);

    // 2. Training: mess up setup moves so yellow recovery appears, then solve cube back -> setup resets cleanly to step 0!
    useAppStore.getState().setRoute('training');
    await useTrainingStore.getState().hydrate();
    await useTrainingStore.getState().startSession({ source: 'subset', subsets: ['PLL'], limit: 1 }, 'learn');
    const initialSetupLen = useTrainingStore.getState().repState!.setup.remainingSetupMoves.length;

    // Emit wrong setup moves via SetupTracker (and via store)
    const wrongMove1 =
      useTrainingStore.getState().repState!.setup.remainingSetupMoves[0]?.startsWith('F') ? 'B' : 'F';
    const physWrong1 = mapMoveZ2(wrongMove1)[0] as 'U' | 'R' | 'F' | 'D' | 'L' | 'B';
    mock.emitQuarterMove(physWrong1, 1, t0 + 1000);
    await useTrainingStore
      .getState()
      .processPhysicalCubeMove(physWrong1, useAppStore.getState().facelets, t0 + 1000);
    expect(useTrainingStore.getState().repState?.setup.recoveryMoves.length).toBeGreaterThan(0);

    // Solve the cube via a non-undo path (3 more turns = 4x -> solved!) -> Training setup MUST reset with 0 recovery moves!
    for (let k = 1; k <= 3; k++) {
      mock.emitQuarterMove(physWrong1, 1, t0 + 1000 + k * 600);
      await useTrainingStore
        .getState()
        .processPhysicalCubeMove(physWrong1, useAppStore.getState().facelets, t0 + 1000 + k * 600);
    }
    expect(useTrainingStore.getState().repState?.phase).toBe('setup');
    expect(useTrainingStore.getState().repState?.setup.recoveryMoves).toEqual([]);
    expect(useTrainingStore.getState().repState?.setup.completedCount).toBe(0);
    expect(useTrainingStore.getState().repState?.setup.remainingSetupMoves.length).toBe(initialSetupLen);

    // Also test Training reset when Reset Cube / FACELETS sync reports SOLVED_FACELETS while yellow recovery is active
    mock.emitQuarterMove(physWrong1, 1, t0 + 4000);
    await useTrainingStore
      .getState()
      .processPhysicalCubeMove(physWrong1, useAppStore.getState().facelets, t0 + 4000);
    expect(useTrainingStore.getState().repState?.setup.recoveryMoves.length).toBeGreaterThan(0);

    mock.setFacelets(SOLVED_FACELETS);
    expect(useTrainingStore.getState().repState?.phase).toBe('setup');
    expect(useTrainingStore.getState().repState?.setup.recoveryMoves).toEqual([]);
    expect(useTrainingStore.getState().repState?.setup.completedCount).toBe(0);
  });

  it('Training Reset Gyro calibrates to Yellow-top / Green-front (SCREEN_Z2_QUAT) and maps Yellow-top 4x as U4', async () => {
    // 1. Verify exact GAN i4 3D quaternion math for Training Reset Gyro ('D' = Yellow on top, Green in front)
    const arbitraryHold: readonly [number, number, number, number] = [0.24, -0.35, 0.51, 0.7484];
    const zeroForYellowTop = multiplyQuaternions(arbitraryHold, invertQuaternion(GAN_Z2_QUAT));

    // Holding still at arbitraryHold after Reset Gyro('D') -> screen quaternion MUST be SCREEN_Z2_QUAT ([0, 0, ±1, 0])!
    const relHold = ganToScreenQuaternion(computeRelativeQuaternion(arbitraryHold, zeroForYellowTop));
    expect(Math.abs(relHold[0])).toBeLessThan(1e-5);
    expect(Math.abs(relHold[1])).toBeLessThan(1e-5);
    expect(Math.abs(Math.abs(relHold[2]) - 1)).toBeLessThan(1e-5);
    expect(Math.abs(relHold[3])).toBeLessThan(1e-5);

    // Physically flipping cube 180° around Green-front back to White-top -> screen quaternion MUST become identity ([0, 0, 0, ±1])!
    const flippedToWhiteTop = multiplyQuaternions(arbitraryHold, GAN_Z2_QUAT);
    const relWhite = ganToScreenQuaternion(
      computeRelativeQuaternion(flippedToWhiteTop, zeroForYellowTop),
    );
    expect(Math.abs(relWhite[0])).toBeLessThan(1e-5);
    expect(Math.abs(relWhite[1])).toBeLessThan(1e-5);
    expect(Math.abs(relWhite[2])).toBeLessThan(1e-5);
    expect(Math.abs(Math.abs(relWhite[3]) - 1)).toBeLessThan(1e-5);

    // 2. Store + Gesture verification in Training: physical Yellow top ('D' on GAN i4) 8x -> fires U8 -> RESET_GYRO -> SCREEN_Z2_QUAT!
    const db = createTrainerDb(`train-gyro-${Date.now()}-${Math.random()}`);
    testDbs.push(db);
    await useAppStore.getState().init(db);
    await useAppStore.getState().connectSmartCube(true);
    useAppStore.getState().setRoute('training');
    await useTrainingStore.getState().hydrate();
    await useTrainingStore.getState().startSession({ source: 'subset', subsets: ['PLL'], limit: 2 }, 'learn');

    useAppStore.setState({ gyroStraightFront: false, quaternion: [0, 0, 0, 1] });
    const mock = useAppStore.getState().client as MockGanCubeClient;
    const t0 = Date.now();
    // Spin the TOP YELLOW face (physical GAN face 'D') 8x CW -> MUST trigger U8 (RESET_GYRO), NOT D8 (RESET_CUBE)!
    for (let i = 0; i < 8; i++) {
      mock.emitQuarterMove('D', 1, t0 + i * 90);
    }

    const afterU8 = useAppStore.getState();
    expect(afterU8.gyroStraightFront).toBe(true);
    expect(afterU8.quaternion).toEqual(SCREEN_Z2_QUAT);
    expect(afterU8.toast?.message).toMatch(/Vàng/i);
  });

  it('never automatically resets Smart Cube gyro when a solve finishes or when advancing scrambles', async () => {
    const db = createTrainerDb(`no-auto-gyro-reset-${Date.now()}-${Math.random()}`);
    testDbs.push(db);
    await useAppStore.getState().init(db);
    useAppStore.getState().setRoute('playground');
    await useAppStore.getState().connectSmartCube(true);

    // Even if an existing user had legacy gyroDriftCorrection: true persisted in IndexedDB,
    // completing a solve or advancing scrambles must NEVER call client.resetGyro()!
    await useAppStore.getState().saveSettingsPatch({ gyroDriftCorrection: true });

    const mock = useAppStore.getState().client as MockGanCubeClient;
    const resetGyroSpy = vi.spyOn(mock, 'resetGyro');

    // Simulate a real solve (scramble R, then solve with R')
    useAppStore.getState().setScramble('R');
    const t0 = Date.now();
    mock.emitQuarterMove('R', 1, t0);
    expect(useAppStore.getState().timerPhase).toBe('ready');

    // Start and immediately finish solve by turning R'
    mock.emitQuarterMove('R', -1, t0 + 500);
    // Allow async stopTimerNow() to finish saving and generating next scramble
    for (let i = 0; i < 40 && useAppStore.getState().timerPhase !== 'finished'; i++) {
      await new Promise((resolve) => setTimeout(resolve, 15));
    }

    expect(useAppStore.getState().timerPhase).toBe('finished');
    expect(resetGyroSpy).not.toHaveBeenCalled();

    // Advancing to next scramble must ALSO never auto-reset gyro!
    await useAppStore.getState().nextScramble();
    expect(resetGyroSpy).not.toHaveBeenCalled();

    // Only explicit user Reset Gyro should invoke client.resetGyro()
    useAppStore.getState().resetGyro();
    expect(resetGyroSpy).toHaveBeenCalledTimes(1);
    resetGyroSpy.mockRestore();
  });

  it('silently applies +2 when overturning 1, 2, or 3 turns within 500ms (including during async save) with no toast', async () => {
    const db = createTrainerDb(`overturn-multi-${Date.now()}-${Math.random()}`);
    testDbs.push(db);
    await useAppStore.getState().init(db);
    await useAppStore.getState().saveSettingsPatch({
      autoPenalizeOverturns: true,
      inspectionEnabled: false,
    });
    await useAppStore.getState().connectSmartCube(true);
    const mock = useAppStore.getState().client as MockGanCubeClient;

    // 1. Overturn 3 turns IMMEDIATELY after solve finishes (during async stopTimerNow save!)
    useAppStore.getState().setScramble('R');
    mock.emitQuarterMove('R', 1, 1000);
    expect(useAppStore.getState().timerPhase).toBe('ready');

    // Solve with R', then immediately overturn U, U, U (3 turns!) while stopTimerNow is awaiting DB
    mock.emitQuarterMove('R', -1, 1200);
    mock.emitQuarterMove('U', 1, 1260);
    mock.emitQuarterMove('U', 1, 1320);
    mock.emitQuarterMove('U', 1, 1380);

    await new Promise((r) => setTimeout(r, 180));
    const after3 = useAppStore.getState();
    expect(after3.timerPhase).toBe('finished');
    expect(after3.solves[0]?.penalty).toBe('+2');
    expect(after3.toast?.message ?? '').not.toMatch(/xoay lố/i);
  });
});
