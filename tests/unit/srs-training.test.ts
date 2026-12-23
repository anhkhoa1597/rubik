import { describe, expect, it } from 'vitest';
import { SOLVED_FACELETS, applyAlg, applyMove } from '../../src/modules/cube-engine';
import { loadCoreSubsets, resolveDirectionalCase } from '../../src/modules/alg-catalog';
import {
  SetupTracker,
  applyRepToSrsCard,
  buildTrainingDeck,
  computeAutoRating,
  createInitialSrsCard,
  formatIntervalLabel,
  TrainingRepController,
} from '../../src/modules/srs-training';
import { type AlgPreferenceRecord, type SrsCardRecord } from '../../src/modules/storage-backup';

describe('srs-training: SetupTracker with wrong-turn auto-recovery', () => {
  it('advances cleanly on correct turns and recovers automatically from 1-2 wrong turns', () => {
    const setup = "R U' R'";
    const tracker = new SetupTracker(setup);

    expect(tracker.getSnapshot().completed).toBe(false);
    expect(tracker.getSnapshot().expectedNextMove).toBe('R');

    // Correct first move R
    let facelets = applyMove(SOLVED_FACELETS, 'R');
    tracker.pushMove('R', facelets);
    expect(tracker.getSnapshot().expectedNextMove).toBe("U'");
    expect(tracker.getSnapshot().recoveryMoves).toEqual([]);

    // User accidentally turns F then D (2 wrong turns!)
    facelets = applyMove(facelets, 'F');
    tracker.pushMove('F', facelets);
    expect(tracker.getSnapshot().recoveryMoves).toEqual(["F'"]);
    expect(tracker.getSnapshot().expectedNextMove).toBe("F'");

    facelets = applyMove(facelets, 'D');
    tracker.pushMove('D', facelets);
    expect(tracker.getSnapshot().recoveryMoves).toEqual(["D'", "F'"]);
    expect(tracker.getSnapshot().expectedNextMove).toBe("D'");

    // User follows recovery moves D' then F' -> back on track for U'
    facelets = applyMove(facelets, "D'");
    tracker.pushMove("D'", facelets);
    expect(tracker.getSnapshot().recoveryMoves).toEqual(["F'"]);

    facelets = applyMove(facelets, "F'");
    tracker.pushMove("F'", facelets);
    expect(tracker.getSnapshot().recoveryMoves).toEqual([]);
    expect(tracker.getSnapshot().expectedNextMove).toBe("U'");

    // Finish remaining setup U' R'
    facelets = applyMove(facelets, "U'");
    tracker.pushMove("U'", facelets);
    facelets = applyMove(facelets, "R'");
    tracker.pushMove("R'", facelets);
    expect(tracker.getSnapshot().completed).toBe(true);
  });
});

describe('srs-training: FSRS auto-grader & 3-stage mastery progression', () => {
  it('auto-grades attempts into Again (1), Hard (2), Good (3), and Easy (4)', () => {
    expect(
      computeAutoRating({
        solvedCorrectly: true,
        matchedSavedAlg: true,
        strictAlgMode: true,
        usedHint: true,
        wrongTurns: 0,
        recognitionMs: 500,
        executionMs: 800,
        targetExecMs: 1200,
      }),
    ).toBe(1);

    // Fell back to old habit in Strict Alg mode -> Again (1)
    expect(
      computeAutoRating({
        solvedCorrectly: true,
        matchedSavedAlg: false,
        strictAlgMode: true,
        usedHint: false,
        wrongTurns: 0,
        recognitionMs: 700,
        executionMs: 1100,
        targetExecMs: 1200,
      }),
    ).toBe(1);

    // Slow recognition (> 1800ms) -> Hard (2)
    expect(
      computeAutoRating({
        solvedCorrectly: true,
        matchedSavedAlg: true,
        strictAlgMode: true,
        usedHint: false,
        wrongTurns: 0,
        recognitionMs: 2200,
        executionMs: 1100,
        targetExecMs: 1200,
      }),
    ).toBe(2);

    // Clean within target -> Good (3)
    expect(
      computeAutoRating({
        solvedCorrectly: true,
        matchedSavedAlg: true,
        strictAlgMode: true,
        usedHint: false,
        wrongTurns: 0,
        recognitionMs: 1100,
        executionMs: 1300,
        targetExecMs: 1200,
      }),
    ).toBe(3);

    // Snap recognition <= 900ms & crisp execution <= 0.95 * target -> Easy (4)
    expect(
      computeAutoRating({
        solvedCorrectly: true,
        matchedSavedAlg: true,
        strictAlgMode: true,
        usedHint: false,
        wrongTurns: 0,
        recognitionMs: 650,
        executionMs: 1000,
        targetExecMs: 1200,
      }),
    ).toBe(4);
  });

  it('promotes Learn -> Fade -> Review via ts-fsrs and clears habitFlagged after 2 clean Blind reps', () => {
    const t0 = 1_750_000_000_000;
    let card: SrsCardRecord = {
      ...createInitialSrsCard('F2L-1', 'BL', t0),
      habitFlagged: true,
      habitDriftCount: 1,
    };

    // 2 clean reps in learn -> promotes to fade
    card = applyRepToSrsCard(card, { rating: 3, recogMs: 700, execMs: 900, nowMs: t0 + 1000 }).card;
    expect(card.stage).toBe('learn');
    card = applyRepToSrsCard(card, { rating: 3, recogMs: 650, execMs: 850, nowMs: t0 + 2000 }).card;
    expect(card.stage).toBe('fade');

    // 2 clean reps in fade -> graduates to review with FSRS card
    card = applyRepToSrsCard(card, { rating: 3, recogMs: 800, execMs: 900, nowMs: t0 + 3000 }).card;
    expect(card.stage).toBe('fade');
    card = applyRepToSrsCard(card, { rating: 4, recogMs: 600, execMs: 800, nowMs: t0 + 4000 }).card;
    expect(card.stage).toBe('review');
    expect(card.fsrsCard).not.toBeNull();
    expect(card.dueAt).toBeGreaterThan(t0 + 4000);

    // 2 clean Blind Drill reps in review clear habitFlagged
    const res1 = applyRepToSrsCard(card, { rating: 3, recogMs: 750, execMs: 820, nowMs: t0 + 5000 });
    expect(res1.card.habitFlagged).toBe(true);
    const res2 = applyRepToSrsCard(res1.card, { rating: 4, recogMs: 600, execMs: 780, nowMs: t0 + 6000 });
    expect(res2.card.habitFlagged).toBe(false);
    expect(formatIntervalLabel(res2.nextIntervalMs)).toBeTruthy();
  });
});

describe('srs-training: 4-direction deck builder & Blind Drill rep controller', () => {
  it('prioritizes habit-flagged directional cases first and filters by direction', async () => {
    const core = await loadCoreSubsets();
    const prefs: AlgPreferenceRecord[] = [
      {
        directionalId: 'F2L-1::BL',
        caseId: 'F2L-1',
        direction: 'BL',
        starred: true,
        selectedVariantId: null,
        customVariants: [],
        updatedAt: 1000,
      },
      {
        directionalId: 'F2L-1::FR',
        caseId: 'F2L-1',
        direction: 'FR',
        starred: true,
        selectedVariantId: null,
        customVariants: [],
        updatedAt: 1000,
      },
    ];
    const cards: SrsCardRecord[] = [
      {
        ...createInitialSrsCard('F2L-1', 'BL', 1000),
        habitFlagged: true,
        habitDriftCount: 2,
      },
    ];

    const deck = buildTrainingDeck({
      cases: core,
      prefs,
      srsCards: cards,
      filter: {
        source: 'starred',
        subsets: ['F2L'],
        directions: ['BL'],
        limit: 10,
      },
      nowMs: 2000,
    });

    expect(deck).toHaveLength(1);
    expect(deck[0]?.directionalId).toBe('F2L-1::BL');
    expect(deck[0]?.habitFlagged).toBe(true);
  });

  it('runs a full Blind Drill rep splitting Recognition Time and Execution Time', async () => {
    const core = await loadCoreSubsets();
    const f2l1 = core.find((c) => c.subset === 'F2L' && c.name === 'F2L 1')!;
    const bl = resolveDirectionalCase(f2l1, 'BL');
    const targetAlg = bl.variants[0]!.moves; // "U L U' L'"

    const ctrl = new TrainingRepController({
      directionalCase: bl,
      targetAlgMoves: targetAlg,
      targetExecMs: 1000,
      stage: 'review',
      strictAlgMode: true,
      randomAuf: '', // deterministic test
    });

    // Step 1: perform setup moves on cube
    let facelets = SOLVED_FACELETS;
    for (const m of bl.setup.split(' ')) {
      facelets = applyMove(facelets, m);
      ctrl.handleMove(m, facelets, 1000);
    }
    expect(ctrl.getState().phase).toBe('ready');

    // Step 2: 600ms recognition pause, then execute U L U' L' over 450ms
    const execMoves = targetAlg.split(' ');
    const timestamps = [1600, 1750, 1900, 2050];
    execMoves.forEach((m, i) => {
      facelets = applyMove(facelets, m);
      ctrl.handleMove(m, facelets, timestamps[i]!);
    });

    const done = ctrl.getState();
    expect(done.phase).toBe('result');
    expect(done.result?.recognitionMs).toBe(600);
    expect(done.result?.executionMs).toBe(450);
    expect(done.result?.matchedSavedAlg).toBe(true);
    expect(done.result?.autoRating).toBe(4); // snap recog 600ms + fast exec 450ms -> Easy!
    expect(facelets).toBe(applyAlg(SOLVED_FACELETS, ''));
  });

  it('rotates through distinct non-spoiling scrambles across Training reps', async () => {
    const core = await loadCoreSubsets();
    const tPerm = core.find((c) => c.subset === 'PLL' && /T perm/i.test(c.name))!;
    const resolved = resolveDirectionalCase(tPerm, '0');
    expect(resolved.scrambles.length).toBeGreaterThanOrEqual(3);

    const seen = new Set<string>();
    for (let idx = 0; idx < 3; idx++) {
      const ctrl = new TrainingRepController({
        directionalCase: resolved,
        targetAlgMoves: resolved.variants[0]!.moves,
        targetExecMs: 1200,
        stage: 'learn',
        strictAlgMode: true,
        scrambleIndex: idx,
        randomAuf: '',
      });
      const st = ctrl.getState();
      expect(st.scrambleIndex).toBe(idx);
      expect(st.scramblePoolSize).toBe(resolved.scrambles.length);
      seen.add(st.activeSetupScramble);

      // Apply chosen non-spoiling scramble, then execute T perm -> solves back cleanly!
      let facelets = SOLVED_FACELETS;
      for (const m of st.activeSetupScramble.split(' ')) {
        facelets = applyMove(facelets, m);
        ctrl.handleMove(m, facelets, 1000);
      }
      expect(ctrl.getState().phase).toBe('ready');

      for (const m of resolved.variants[0]!.moves.split(' ')) {
        facelets = applyMove(facelets, m);
        ctrl.handleMove(m, facelets, 1800);
      }
      expect(ctrl.getState().phase).toBe('result');
      expect(facelets).toBe(SOLVED_FACELETS);
    }

    expect(seen.size).toBe(3);
  });
});
