import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { buildCaseLookupIndex, loadCoreSubsets } from '../../src/modules/alg-catalog';
import {
  createTrainerDb,
  listTrainingDecks,
  saveSolveWithDetail,
  type PhaseBreakdownRecord,
  type TrainerDb,
} from '../../src/modules/storage-backup';
import {
  applyPlaygroundPhaseToSrsCard,
  applyRepToSrsCard,
  buildSmartSrsReport,
  buildTrainingDeck,
  computePersonalBenchmarks,
  ingestSolveIntoSrs,
  syncSolveHistoryToSrs,
} from '../../src/modules/srs-training';
import { useAppStore } from '../../src/stores/useAppStore';
import { useTrainingStore } from '../../src/features/training/useTrainingStore';
import { TrainingPage } from '../../src/features/training/TrainingPage';

const dbs: TrainerDb[] = [];

function freshDb(name: string): TrainerDb {
  const db = createTrainerDb(`smart-srs-${name}-${Date.now()}-${Math.random()}`);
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

function makePhase(partial: Partial<PhaseBreakdownRecord> & Pick<PhaseBreakdownRecord, 'phase' | 'caseId' | 'direction' | 'directionalId'>): PhaseBreakdownRecord {
  const recog = partial.recognitionMs ?? 550;
  const exec = partial.executionMs ?? 1400;
  const stm = partial.stm ?? 10;
  return {
    phase: partial.phase,
    startMoveIdx: 0,
    endMoveIdx: 10,
    recognitionMs: recog,
    executionMs: exec,
    durationMs: recog + exec,
    stm,
    tps: partial.tps ?? Number((stm / ((recog + exec) / 1000)).toFixed(2)),
    fluencyPct: partial.fluencyPct ?? 82,
    qualityTag: partial.qualityTag ?? 'optimal',
    moves: partial.moves ?? ['R', 'U', "R'", "U'"],
    caseId: partial.caseId,
    direction: partial.direction,
    directionalId: partial.directionalId,
    phaseMerged: partial.phaseMerged ?? false,
  };
}

describe('smart SRS from solve history: multi-signal diagnosis, implicit FSRS, and backfill', () => {
  it('flags inefficient 2-look & slow-recognition unstarred cases while keeping clean/mastered cases out of SRS queue', async () => {
    const db = freshDb('signals');
    const core = await loadCoreSubsets();
    const lookupIndex = buildCaseLookupIndex(core);

    const oll1 = core.find((c) => c.subset === 'OLL' && c.name === 'OLL 1')!;
    const pllT = core.find((c) => c.subset === 'PLL' && /T perm/i.test(c.name))!;
    const pllY = core.find((c) => c.subset === 'PLL' && /Y perm/i.test(c.name))!;
    const f2l1 = core.find((c) => c.subset === 'F2L' && c.name === 'F2L 1')!;

    const t0 = 1_760_000_000_000;

    // Ingest a solve with 4 distinct performance profiles:
    // 1. OLL 1: severe 2-look excess STM (+7 STM -> blunder -> high urgency, Learn mode)
    // 2. PLL Y: huge recognition pause (1.9s -> slow_recognition -> medium/high urgency, Drill mode)
    // 3. PLL T: clean optimal fast execution (snappy recog + optimal STM -> mastered, NOT due!)
    // 4. F2L 1: merged multislot / better_than_saved -> NEVER penalized!
    await ingestSolveIntoSrs(db, {
      solveId: 'solve-smart-1',
      timestampMs: t0,
      lookupIndex,
      targetTps: 4.5,
      phases: [
        makePhase({
          phase: 'OLL',
          caseId: oll1.id,
          direction: '0',
          directionalId: `${oll1.id}::0`,
          stm: 18, // optimal is 11 -> +7 STM!
          recognitionMs: 800,
          executionMs: 3600,
          tps: 4.0,
          fluencyPct: 68,
          qualityTag: 'blunder',
        }),
        makePhase({
          phase: 'PLL',
          caseId: pllY.id,
          direction: '0',
          directionalId: `${pllY.id}::0`,
          stm: 17,
          recognitionMs: 1900, // huge recognition pause!
          executionMs: 2600,
          tps: 3.8,
          fluencyPct: 72,
          qualityTag: 'fumble',
        }),
        makePhase({
          phase: 'PLL',
          caseId: pllT.id,
          direction: '0',
          directionalId: `${pllT.id}::0`,
          stm: 14,
          recognitionMs: 420,
          executionMs: 1900,
          tps: 6.0,
          fluencyPct: 90,
          qualityTag: 'optimal',
        }),
        makePhase({
          phase: 'F2L-1',
          caseId: f2l1.id,
          direction: 'FR',
          directionalId: `${f2l1.id}::FR`,
          stm: 4,
          recognitionMs: 300,
          executionMs: 700,
          tps: 4.0,
          fluencyPct: 88,
          qualityTag: 'brilliant',
          phaseMerged: true,
        }),
      ],
      habitFindings: [],
    });

    const cards = await db.srsCards.toArray();
    expect(cards).toHaveLength(4);

    const report = buildSmartSrsReport(cards, { targetTps: 4.5, nowMs: t0 + 1000 });
    expect(report.trackedCasesCount).toBe(4);
    expect(report.totalSolveEncounters).toBe(4);
    expect(report.masteredCount).toBe(2); // PLL T and F2L 1 are healthy/mastered!

    const recIds = report.recommendations.map((r) => r.directionalId);
    expect(recIds).toContain(`${oll1.id}::0`);
    expect(recIds).toContain(`${pllY.id}::0`);
    expect(recIds).not.toContain(`${pllT.id}::0`);
    expect(recIds).not.toContain(`${f2l1.id}::FR`);

    // OLL 1 blunder (+7 STM) should rank above PLL Y recognition pause and recommend 'learn'
    const ollEval = report.byDirectionalId.get(`${oll1.id}::0`)!;
    const pllYEval = report.byDirectionalId.get(`${pllY.id}::0`)!;
    expect(ollEval.urgencyScore).toBeGreaterThan(pllYEval.urgencyScore);
    expect(ollEval.reasons.some((r) => r.reason === 'inefficient_stm')).toBe(true);
    expect(ollEval.recommendedMode).toBe('learn');
    expect(pllYEval.reasons.some((r) => r.reason === 'slow_recognition')).toBe(true);
    expect(pllYEval.recommendedMode).toBe('drill');

    // buildTrainingDeck(source: 'due') uses Smart SRS ranking order!
    const deck = buildTrainingDeck({
      cases: core,
      prefs: [],
      srsCards: cards,
      filter: { source: 'due', limit: 10 },
      nowMs: t0 + 1000,
      targetTps: 4.5,
    });
    expect(deck.map((d) => d.directionalId)).toEqual([`${oll1.id}::0`, `${pllY.id}::0`]);
  });

  it('clears a Playground weakness from Smart SRS once the player drills & graduates it in Training', () => {
    const t0 = 1_760_000_000_000;
    const bench = computePersonalBenchmarks([], 4.5);

    const { card: weakCard } = applyPlaygroundPhaseToSrsCard(null, {
      solveId: 'solve-w1',
      caseId: 'OLL-1',
      direction: '0',
      phase: makePhase({
        phase: 'OLL',
        caseId: 'OLL-1',
        direction: '0',
        directionalId: 'OLL-1::0',
        stm: 18,
        recognitionMs: 1300,
        executionMs: 3200,
        tps: 3.1,
        fluencyPct: 52,
        qualityTag: 'blunder',
      }),
      expectedStm: 11,
      benchmarks: bench,
      timestampMs: t0,
    });

    const beforeTraining = buildSmartSrsReport([weakCard], { targetTps: 4.5, nowMs: t0 + 1000 });
    expect(beforeTraining.recommendations).toHaveLength(1);

    // Complete 4 clean Training reps (learn x2 -> fade x2 -> review with future dueAt)
    let trained = weakCard;
    for (let i = 1; i <= 4; i++) {
      trained = applyRepToSrsCard(trained, {
        rating: 4,
        recogMs: 500,
        execMs: 1100,
        nowMs: t0 + i * 60_000,
      }).card;
    }
    expect(trained.stage).toBe('review');
    expect(trained.dueAt).toBeGreaterThan(t0 + 4 * 60_000);

    const afterTraining = buildSmartSrsReport([trained], {
      targetTps: 4.5,
      nowMs: t0 + 5 * 60_000,
    });
    expect(afterTraining.recommendations).toHaveLength(0);
    expect(afterTraining.masteredCount).toBe(1);
  });

  it('backfills existing solve history idempotently and renders SmartSrsPanel with snooze & Save as Custom Deck', async () => {
    const db = freshDb('ui-backfill');
    const core = await loadCoreSubsets();
    const lookupIndex = buildCaseLookupIndex(core);
    const oll1 = core.find((c) => c.subset === 'OLL' && c.name === 'OLL 1')!;
    const t0 = Date.now() - 30_000;

    // Pre-populate historical smart solve BEFORE TrainingPage initializes
    await saveSolveWithDetail(
      db,
      {
        id: 'hist-solve-1',
        sessionId: 'default-session',
        timestamp: t0,
        timeMs: 14500,
        penalty: 'none',
        scramble: "R U R' U'",
        isSmartCube: true,
        stm: 58,
        tps: 4.0,
        fluencyPct: 68,
        habitDriftCount: 0,
      },
      {
        solveId: 'hist-solve-1',
        moves: [],
        phases: [
          makePhase({
            phase: 'OLL',
            caseId: oll1.id,
            direction: '0',
            directionalId: `${oll1.id}::0`,
            stm: 19,
            recognitionMs: 1450,
            executionMs: 3100,
            tps: 2.5,
            fluencyPct: 50,
            qualityTag: 'blunder',
          }),
        ],
        habitFindings: [],
      },
    );

    // Verify syncSolveHistoryToSrs is strictly idempotent (calling twice never double-counts!)
    const firstSync = await syncSolveHistoryToSrs(db, lookupIndex, 4.5);
    expect(firstSync.syncedSolves).toBe(1);
    const secondSync = await syncSolveHistoryToSrs(db, lookupIndex, 4.5);
    expect(secondSync.syncedSolves).toBe(0);
    const cardAfter = await db.srsCards.get(`${oll1.id}::0`);
    expect(cardAfter?.playgroundStats?.encounters).toBe(1);

    // Mount TrainingPage and verify SmartSrsPanel automatically opens and displays diagnosis!
    await useAppStore.getState().init(db);
    render(<TrainingPage />);

    const panel = await screen.findByTestId('smart-srs-panel');
    expect(panel.textContent).toContain('thế cần ôn hôm nay');
    expect(await screen.findByTestId(`smart-srs-row-${oll1.id}::0`)).toBeTruthy();

    // Save recommended SRS cases as a Custom Training Session
    fireEvent.click(screen.getByRole('button', { name: /lưu thành phiên riêng/i }));
    await waitFor(async () => {
      const decks = await listTrainingDecks(db);
      expect(decks.length).toBeGreaterThanOrEqual(1);
      expect(decks[0]?.directionalIds).toContain(`${oll1.id}::0`);
    });

    // Snooze the recommended case -> disappears cleanly from Smart SRS!
    fireEvent.click(screen.getByRole('button', { name: /tạm ẩn OLL 1 0° 3 ngày/i }));
    await waitFor(() => {
      expect(screen.queryByTestId(`smart-srs-row-${oll1.id}::0`)).toBeNull();
    });
  });

  it('handles forceRebuild rescan cleanly when older solves precede a newer FSRS review (no negative delta_t crash)', async () => {
    const db = freshDb('rescan-order');
    const core = await loadCoreSubsets();
    const lookupIndex = buildCaseLookupIndex(core);
    const pllT = core.find((c) => c.subset === 'PLL' && /T perm/i.test(c.name))!;
    const now = Date.now();
    const twoDaysAgo = now - 2 * 86_400_000;

    // 1. Seed a card whose FSRS last_review is NOW (newer than the historical solve!)
    let card = applyPlaygroundPhaseToSrsCard(null, {
      solveId: 'recent-solve',
      caseId: pllT.id,
      direction: '0',
      phase: makePhase({
        phase: 'PLL',
        caseId: pllT.id,
        direction: '0',
        directionalId: `${pllT.id}::0`,
        stm: 14,
        recognitionMs: 500,
        executionMs: 2000,
      }),
      expectedStm: 14,
      benchmarks: computePersonalBenchmarks([], 4.5),
      timestampMs: now,
    }).card;
    card = applyRepToSrsCard(card, { rating: 4, recogMs: 450, execMs: 1800, nowMs: now + 5000 }).card;
    await db.srsCards.put(card);

    // 2. Seed an OLDER solve from 2 days ago
    await saveSolveWithDetail(
      db,
      {
        id: 'older-solve-2d',
        sessionId: 'default-session',
        timestamp: twoDaysAgo,
        timeMs: 12000,
        penalty: 'none',
        scramble: "R U R' U'",
        isSmartCube: true,
        stm: 50,
        tps: 4.1,
        fluencyPct: 75,
        habitDriftCount: 0,
      },
      {
        solveId: 'older-solve-2d',
        moves: [],
        phases: [
          makePhase({
            phase: 'PLL',
            caseId: pllT.id,
            direction: '0',
            directionalId: `${pllT.id}::0`,
            stm: 19,
            recognitionMs: 1500,
            executionMs: 3000,
            qualityTag: 'blunder',
          }),
        ],
        habitFindings: [],
      },
    );

    // 3. Force rebuild must NOT throw FSRSValidationError("Invalid delta_t -1")!
    const res = await syncSolveHistoryToSrs(db, lookupIndex, 4.5, { forceRebuild: true });
    expect(res.totalAnalyzedSolves).toBe(1);
    const updated = await db.srsCards.get(`${pllT.id}::0`);
    expect(updated?.playgroundStats?.encounters).toBe(1);
    const report = buildSmartSrsReport(updated ? [updated] : [], { nowMs: now + 10_000 });
    expect(report.trackedCasesCount).toBe(1);
  });

  it('never flags F2L / AF2L in Smart SRS for slow recognition alone, but still flags long / suboptimal F2L', () => {
    const t0 = 1_760_000_000_000;
    const bench = computePersonalBenchmarks([], 4.5);

    // 1. Optimal F2L pair with long 2.4s lookahead recognition pause -> clean, NOT flagged in Smart SRS!
    const { card: slowRecogF2l, evaluation: slowEval } = applyPlaygroundPhaseToSrsCard(null, {
      solveId: 'solve-f2l-recog',
      caseId: 'F2L-12',
      direction: 'FR',
      phase: makePhase({
        phase: 'F2L-1',
        caseId: 'F2L-12',
        direction: 'FR',
        directionalId: 'F2L-12::FR',
        stm: 7,
        recognitionMs: 2400,
        executionMs: 1100,
        tps: 2.0,
        fluencyPct: 78,
        qualityTag: 'fumble',
      }),
      expectedStm: 7,
      benchmarks: bench,
      timestampMs: t0,
    });
    expect(slowEval.isClean).toBe(true);
    expect(slowEval.rating).toBeGreaterThanOrEqual(3);

    // 2. Long / suboptimal F2L pair (+5 STM blunder) -> flagged in Smart SRS with inefficient_stm!
    const { card: longF2l, evaluation: longEval } = applyPlaygroundPhaseToSrsCard(null, {
      solveId: 'solve-f2l-long',
      caseId: 'F2L-13',
      direction: 'FR',
      phase: makePhase({
        phase: 'F2L-2',
        caseId: 'F2L-13',
        direction: 'FR',
        directionalId: 'F2L-13::FR',
        stm: 12,
        recognitionMs: 450,
        executionMs: 1800,
        tps: 5.3,
        fluencyPct: 84,
        qualityTag: 'blunder',
      }),
      expectedStm: 7,
      benchmarks: bench,
      timestampMs: t0,
    });
    expect(longEval.isBlunder).toBe(true);
    expect(longEval.rating).toBe(1);

    const report = buildSmartSrsReport([slowRecogF2l, longF2l], {
      targetTps: 4.5,
      nowMs: t0 + 1000,
    });
    expect(report.recommendations.map((r) => r.directionalId)).toEqual(['F2L-13::FR']);
    expect(report.byDirectionalId.get('F2L-12::FR')?.needsReview).toBe(false);
    expect(report.byDirectionalId.get('F2L-12::FR')?.reasons).toHaveLength(0);
    expect(report.byDirectionalId.get('F2L-13::FR')?.reasons.some((r) => r.reason === 'inefficient_stm')).toBe(true);
  });
});
