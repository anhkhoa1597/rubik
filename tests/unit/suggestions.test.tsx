import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  buildCaseLookupIndex,
  loadCoreSubsets,
  resolveDirectionalCase,
} from '../../src/modules/alg-catalog';
import { extractPostSolveSuggestions } from '../../src/modules/cfop-analyzer';
import { MockGanCubeClient } from '../../src/modules/gan-ble';
import {
  createTrainerDb,
  toggleStarDirection,
  type SolveDetailRecord,
  type TrainerDb,
} from '../../src/modules/storage-backup';
import { HabitBanner } from '../../src/features/playground/HabitBanner';
import { useAppStore } from '../../src/stores/useAppStore';

const testDbs: TrainerDb[] = [];

function freshDb(label: string): TrainerDb {
  const db = createTrainerDb(`sug-test-${label}-${Date.now()}-${Math.random()}`);
  testDbs.push(db);
  return db;
}

afterEach(async () => {
  cleanup();
  await useAppStore.getState().disconnectSmartCube();
  while (testDbs.length > 0) {
    const db = testDbs.pop();
    if (db) {
      db.close();
      await db.delete();
    }
  }
});

describe('extractPostSolveSuggestions', () => {
  it('detects forgot_or_wrong (2-look / excess STM), too_slow, learn_optimal, and NEVER nags on better_than_saved', async () => {
    const cases = await loadCoreSubsets();
    const index = buildCaseLookupIndex(cases);
    const pllCase = cases.find((c) => c.subset === 'PLL' && /T perm/i.test(c.name))!;
    const pll0 = resolveDirectionalCase(pllCase, '0');
    const savedAlg = pll0.variants[0]!.moves;
    const savedMoves = savedAlg.split(/\s+/);
    const savedStm = pll0.variants[0]!.stm;

    // 1. Forgot / two-look (+8 STM drift)
    const forgotDetail: SolveDetailRecord = {
      solveId: 's-forgot',
      moves: [],
      phases: [],
      habitFindings: [
        {
          phase: 'PLL',
          directionalId: pll0.directionalId,
          caseId: pll0.caseId,
          direction: '0',
          verdict: 'habit_drift',
          savedAlgMoves: savedAlg,
          savedAlgStm: savedStm,
          actualMoves: savedMoves,
          actualStm: savedStm + 8,
          actualTimeMs: 4200,
          baselineExecMs: 2100,
          stmDelta: 8,
          timeDeltaMs: 2100,
          queuedForSrs: true,
        },
      ],
    };

    const forgotSuggestions = extractPostSolveSuggestions(forgotDetail, index, {
      showRefreshSuggestions: true,
      showLearnSuggestions: true,
    });
    expect(forgotSuggestions).toHaveLength(1);
    expect(forgotSuggestions[0]!.reason).toBe('forgot_or_wrong');
    expect(forgotSuggestions[0]!.launchMode).toBe('learn');
    expect(forgotSuggestions[0]!.descriptionLead).toContain('2-look');

    // 2. Too slow (matched STM, slow execution)
    const slowDetail: SolveDetailRecord = {
      solveId: 's-slow',
      moves: [],
      phases: [],
      habitFindings: [
        {
          phase: 'PLL',
          directionalId: pll0.directionalId,
          caseId: pll0.caseId,
          direction: '0',
          verdict: 'habit_drift',
          savedAlgMoves: savedAlg,
          savedAlgStm: savedStm,
          actualMoves: savedMoves,
          actualStm: savedStm,
          actualTimeMs: 4100,
          baselineExecMs: 1800,
          stmDelta: 0,
          timeDeltaMs: 2300,
          slowExecution: true,
          queuedForSrs: true,
        },
      ],
    };

    const slowSuggestions = extractPostSolveSuggestions(slowDetail, index, {
      showRefreshSuggestions: true,
      showLearnSuggestions: true,
    });
    expect(slowSuggestions).toHaveLength(1);
    expect(slowSuggestions[0]!.reason).toBe('too_slow');
    expect(slowSuggestions[0]!.launchMode).toBe('drill');

    // 3. Unstarred blunder -> learn_optimal respects showLearnSuggestions flag
    const blunderDetail: SolveDetailRecord = {
      solveId: 's-blunder',
      moves: [],
      phases: [
        {
          phase: 'PLL',
          startMoveIdx: 0,
          endMoveIdx: 24,
          moves: savedMoves,
          stm: savedStm + 10,
          durationMs: 3600,
          recognitionMs: 600,
          executionMs: 3000,
          tps: 6.5,
          directionalId: pll0.directionalId,
          caseId: pll0.caseId,
          qualityTag: 'blunder',
        },
      ],
      habitFindings: [],
    };
    const learnOn = extractPostSolveSuggestions(blunderDetail, index, {
      showRefreshSuggestions: true,
      showLearnSuggestions: true,
    });
    const learnOff = extractPostSolveSuggestions(blunderDetail, index, {
      showRefreshSuggestions: true,
      showLearnSuggestions: false,
    });
    expect(learnOn).toHaveLength(1);
    expect(learnOn[0]!.reason).toBe('learn_optimal');
    expect(learnOff).toHaveLength(0);

    // 4. better_than_saved -> strictly NEVER emits a suggestion card!
    const betterDetail: SolveDetailRecord = {
      solveId: 's-better',
      moves: [],
      phases: [
        {
          phase: 'PLL',
          startMoveIdx: 0,
          endMoveIdx: 11,
          moves: savedMoves,
          stm: savedStm - 2,
          durationMs: 1200,
          recognitionMs: 300,
          executionMs: 900,
          tps: 9.0,
          directionalId: pll0.directionalId,
          caseId: pll0.caseId,
          qualityTag: 'brilliant',
        },
      ],
      habitFindings: [
        {
          phase: 'PLL',
          directionalId: pll0.directionalId,
          caseId: pll0.caseId,
          direction: '0',
          verdict: 'better_than_saved',
          savedAlgMoves: savedAlg,
          savedAlgStm: savedStm,
          actualMoves: savedMoves,
          actualStm: savedStm - 2,
          actualTimeMs: 1200,
          baselineExecMs: 2200,
          stmDelta: -2,
          timeDeltaMs: -1000,
          queuedForSrs: false,
        },
      ],
    };
    expect(
      extractPostSolveSuggestions(betterDetail, index, {
        showRefreshSuggestions: true,
        showLearnSuggestions: true,
      }),
    ).toHaveLength(0);

    // 5. Priority order: forgot_or_wrong ALWAYS ranks above too_slow (for Last Layer)!
    const ollCase = cases.find((c) => c.subset === 'OLL')!;
    const oll0 = resolveDirectionalCase(ollCase, '0');
    const mixedDetail: SolveDetailRecord = {
      solveId: 's-mixed',
      moves: [],
      phases: [],
      habitFindings: [
        {
          phase: 'OLL',
          directionalId: oll0.directionalId,
          caseId: oll0.caseId,
          direction: '0',
          verdict: 'habit_drift',
          savedAlgMoves: oll0.variants[0]!.moves,
          savedAlgStm: oll0.variants[0]!.stm,
          actualMoves: oll0.variants[0]!.moves.split(/\s+/),
          actualStm: oll0.variants[0]!.stm,
          actualTimeMs: 2800,
          baselineExecMs: 1100,
          stmDelta: 0,
          timeDeltaMs: 1700,
          slowExecution: true,
          queuedForSrs: true,
        },
        forgotDetail.habitFindings[0]!,
      ],
    };
    const mixedSuggestions = extractPostSolveSuggestions(mixedDetail, index, {
      showRefreshSuggestions: true,
      showLearnSuggestions: true,
    });
    expect(mixedSuggestions).toHaveLength(2);
    expect(mixedSuggestions[0]!.reason).toBe('forgot_or_wrong');
    expect(mixedSuggestions[1]!.reason).toBe('too_slow');

    // 6. F2L / AF2L policy: NEVER suggest on slow recognition or slow time alone;
    // ONLY suggest when the executed F2L formula is long / wrong / suboptimal!
    const f2lCase = cases.find((c) => c.subset === 'F2L')!;
    const f2lFr = resolveDirectionalCase(f2lCase, 'FR');
    const af2lCase = cases.find((c) => c.subset === 'AF2L')!;
    const af2lFr = resolveDirectionalCase(af2lCase, 'FR');

    const slowF2lDetail: SolveDetailRecord = {
      solveId: 's-f2l-slow-only',
      moves: [],
      phases: [
        {
          phase: 'F2L-1',
          startMoveIdx: 0,
          endMoveIdx: f2lFr.variants[0]!.stm,
          moves: f2lFr.variants[0]!.moves.split(/\s+/),
          stm: f2lFr.variants[0]!.stm,
          durationMs: 4900,
          recognitionMs: 2600,
          executionMs: 2300,
          tps: 2.1,
          directionalId: f2lFr.directionalId,
          caseId: f2lFr.caseId,
          qualityTag: 'fumble',
        },
        {
          phase: 'F2L-2',
          startMoveIdx: 0,
          endMoveIdx: af2lFr.variants[0]!.stm,
          moves: af2lFr.variants[0]!.moves.split(/\s+/),
          stm: af2lFr.variants[0]!.stm,
          durationMs: 3200,
          recognitionMs: 1900,
          executionMs: 1300,
          tps: 2.5,
          directionalId: af2lFr.directionalId,
          caseId: af2lFr.caseId,
          qualityTag: 'fumble',
        },
      ],
      habitFindings: [
        {
          phase: 'F2L-1',
          directionalId: f2lFr.directionalId,
          caseId: f2lFr.caseId,
          direction: 'FR',
          verdict: 'matched',
          savedAlgMoves: f2lFr.variants[0]!.moves,
          savedAlgStm: f2lFr.variants[0]!.stm,
          actualMoves: f2lFr.variants[0]!.moves.split(/\s+/),
          actualStm: f2lFr.variants[0]!.stm,
          actualTimeMs: 3600,
          baselineExecMs: 1100,
          stmDelta: 0,
          timeDeltaMs: 2500,
          slowExecution: true,
          queuedForSrs: false,
        },
      ],
    };
    expect(
      extractPostSolveSuggestions(slowF2lDetail, index, {
        showRefreshSuggestions: true,
        showLearnSuggestions: true,
      }),
    ).toHaveLength(0);

    // Suboptimal / long F2L (both saved habit_drift with +3 STM AND unstarred blunder +5 STM) STILL suggests!
    const longF2lDetail: SolveDetailRecord = {
      solveId: 's-f2l-long',
      moves: [],
      phases: [
        {
          phase: 'F2L-2',
          startMoveIdx: 0,
          endMoveIdx: af2lFr.variants[0]!.stm + 5,
          moves: af2lFr.variants[0]!.moves.split(/\s+/),
          stm: af2lFr.variants[0]!.stm + 5,
          durationMs: 2400,
          recognitionMs: 400,
          executionMs: 2000,
          tps: 5.0,
          directionalId: af2lFr.directionalId,
          caseId: af2lFr.caseId,
          qualityTag: 'blunder',
        },
      ],
      habitFindings: [
        {
          phase: 'F2L-1',
          directionalId: f2lFr.directionalId,
          caseId: f2lFr.caseId,
          direction: 'FR',
          verdict: 'habit_drift',
          savedAlgMoves: f2lFr.variants[0]!.moves,
          savedAlgStm: f2lFr.variants[0]!.stm,
          actualMoves: f2lFr.variants[0]!.moves.split(/\s+/),
          actualStm: f2lFr.variants[0]!.stm + 3,
          actualTimeMs: 1900,
          baselineExecMs: 1100,
          stmDelta: 3,
          timeDeltaMs: 800,
          slowExecution: false,
          queuedForSrs: true,
        },
      ],
    };
    const longF2lSuggestions = extractPostSolveSuggestions(longF2lDetail, index, {
      showRefreshSuggestions: true,
      showLearnSuggestions: true,
    });
    expect(longF2lSuggestions).toHaveLength(2);
    expect(longF2lSuggestions[0]!.reason).toBe('forgot_or_wrong');
    expect(longF2lSuggestions[1]!.reason).toBe('learn_optimal');

    // 7. Splits slow recognition vs slow execution into two distinct reasons & titles
    const slowRecogDetail: SolveDetailRecord = {
      solveId: 's-slow-recog',
      moves: [],
      phases: [
        {
          phase: 'PLL',
          startMoveIdx: 0,
          endMoveIdx: savedMoves.length - 1,
          moves: savedMoves,
          stm: savedStm,
          durationMs: 3100,
          recognitionMs: 1350,
          executionMs: 1750,
          tps: 7.5,
          directionalId: pll0.directionalId,
          caseId: pll0.caseId,
          qualityTag: 'fumble',
        },
      ],
      habitFindings: [],
    };
    const slowRecogSugs = extractPostSolveSuggestions(slowRecogDetail, index, {
      showRefreshSuggestions: true,
      showLearnSuggestions: true,
    });
    expect(slowRecogSugs).toHaveLength(1);
    expect(slowRecogSugs[0]!.reason).toBe('slow_recognition');
    expect(slowRecogSugs[0]!.title).toBe('Khựng nhận diện thế này');

    const slowExecDetail: SolveDetailRecord = {
      solveId: 's-slow-exec',
      moves: [],
      phases: [
        {
          phase: 'PLL',
          startMoveIdx: 0,
          endMoveIdx: savedMoves.length - 1,
          moves: savedMoves,
          stm: savedStm,
          durationMs: 4200,
          recognitionMs: 550,
          executionMs: 3650,
          tps: 3.6,
          directionalId: pll0.directionalId,
          caseId: pll0.caseId,
          qualityTag: 'fumble',
        },
      ],
      habitFindings: [],
    };
    const slowExecSugs = extractPostSolveSuggestions(slowExecDetail, index, {
      showRefreshSuggestions: true,
      showLearnSuggestions: true,
    });
    expect(slowExecSugs).toHaveLength(1);
    expect(slowExecSugs[0]!.reason).toBe('too_slow');
    expect(slowExecSugs[0]!.title).toBe('Thế này xoay hơi lâu');
  });
});

describe('HabitBanner Suggestion Card UI', () => {
  it('renders suggestion card with [R4] / [L4] buttons and draining progress bar', () => {
    const onAccept = vi.fn();
    const onDismiss = vi.fn();
    const onOpenAnalysis = vi.fn();

    render(
      <HabitBanner
        detail={null}
        suggestions={[
          {
            id: 'sug-1',
            reason: 'forgot_or_wrong',
            directionalId: 'PLL-Jb::0',
            caseId: 'PLL-Jb',
            caseName: 'Jb',
            subset: 'PLL',
            mode: 'angle',
            direction: '0',
            setup: "U R U R2 F' R U R U' R' F R U' R'",
            recommendedAlg: "R U R' F' R U R' U' R' F R2 U' R' U'",
            recommendedStm: 14,
            actualStm: 26,
            actualTimeMs: 4900,
            stmDelta: 12,
            timeDeltaMs: 2200,
            title: 'Đã đến lúc ôn lại thế này',
            descriptionLead: 'Bạn vừa xoay kiểu 2-look / dư +12 bước. Cần ',
            descriptionAccent: 'ôn nhanh lại không?',
            launchMode: 'learn',
          },
        ]}
        onAcceptSuggestion={onAccept}
        onDismissSuggestion={onDismiss}
        onOpenAnalysis={onOpenAnalysis}
      />,
    );

    expect(screen.getByTestId('habit-banner-overlay').className).toContain('fixed');
    expect(screen.getByTestId('habit-banner')).toBeTruthy();
    expect(screen.getByText('Đã đến lúc ôn lại thế này')).toBeTruthy();
    expect(screen.getByText('ôn nhanh lại không?')).toBeTruthy();
    expect(screen.getByTestId('suggestion-progress-bar')).toBeTruthy();

    fireEvent.click(screen.getByTestId('suggestion-accept-btn'));
    expect(onAccept).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('suggestion-dismiss-btn'));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe('Playground hands-free [L4] dismiss integration', () => {
  it('populates postSolveSuggestions after inefficient solve and dismisses cleanly on L4 (4 turns) without changing route', async () => {
    const db = freshDb('l4-dismiss');
    await useAppStore.getState().init(db);

    const store = useAppStore.getState();
    const pllCase = store.coreCases.find((c) => c.subset === 'PLL' && /T perm/i.test(c.name))!;
    const pll0 = resolveDirectionalCase(pllCase, '0');
    const savedAlg = pll0.variants[0]!.moves;

    await toggleStarDirection(db, pllCase.id, '0', true);
    await store.saveSettingsPatch({
      crossColorMode: 'dual',
      showRefreshSuggestions: true,
      autoPenalizeOverturns: false,
    });
    await useAppStore.getState().connectSmartCube(true);
    const mock = useAppStore.getState().client as MockGanCubeClient;

    useAppStore.getState().setScramble(pll0.setup);
    mock.emitAlg(pll0.setup, { startTimestampMs: 1000, stepMs: 10 });

    const inefficient = "R U R' U' ".repeat(6) + savedAlg;
    mock.emitAlg(inefficient, { startTimestampMs: 2000, stepMs: 80 });

    await waitFor(() => {
      expect(useAppStore.getState().postSolveSuggestions.length).toBeGreaterThan(0);
    });
    expect(useAppStore.getState().postSolveSuggestions[0]!.reason).toBe('forgot_or_wrong');

    // Rotate L4 (4 turns) on GAN i4 -> dismisses suggestion card while staying on Playground with clean scrambleTracker!
    const ts = Date.now() + 2000;
    for (let i = 0; i < 4; i++) {
      mock.emitQuarterMove('L', 1, ts + i * 150);
    }

    expect(useAppStore.getState().postSolveSuggestions).toHaveLength(0);
    expect(useAppStore.getState().route).toBe('playground');
    expect(useAppStore.getState().scrambleTracker.wrongMoves).toHaveLength(0);
  });
});
