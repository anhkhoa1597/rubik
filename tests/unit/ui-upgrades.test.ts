import { describe, expect, it } from 'vitest';
import {
  advanceScrambleTracker,
  createScrambleTracker,
  formatAlgString,
  getScrambleTokenStatuses,
} from '../../src/modules/cube-engine';
import { loadSubset, resolveDirectionalCase } from '../../src/modules/alg-catalog';
import { computeCfopInsights, computeFluencyPct } from '../../src/modules/cfop-analyzer';
import { type SolveDetailRecord, type SolveRecord } from '../../src/modules/storage-backup';

describe('UI/UX upgrade core engines', () => {
  it('tracks double moves (half -> yellow -> done) and wrong-turn red recovery during scramble', () => {
    let st = createScrambleTracker("U D2 L'");
    expect(getScrambleTokenStatuses(st)).toEqual(['active', 'pending', 'pending']);

    // Correct U
    st = advanceScrambleTracker(st, 'U');
    expect(st.tokenIdx).toBe(1);
    expect(getScrambleTokenStatuses(st)).toEqual(['just-done', 'active', 'pending']);

    // First 90° of D2 -> half (yellow)
    st = advanceScrambleTracker(st, 'D');
    expect(st.halfTurnPending).toBe(true);
    expect(getScrambleTokenStatuses(st)).toEqual(['done', 'half', 'pending']);

    // Second 90° of D2 -> completed token
    st = advanceScrambleTracker(st, 'D');
    expect(st.tokenIdx).toBe(2);
    expect(st.halfTurnPending).toBe(false);
    expect(getScrambleTokenStatuses(st)).toEqual(['done', 'just-done', 'active']);

    // Wrong turn F -> red recovery F'
    st = advanceScrambleTracker(st, 'F');
    expect(st.recoveryMoves).toEqual(["F'"]);

    // Undo wrong turn F' -> back to expecting L'
    st = advanceScrambleTracker(st, "F'");
    expect(st.recoveryMoves).toEqual([]);

    // Final L' completes scramble
    st = advanceScrambleTracker(st, "L'");
    expect(st.completed).toBe(true);
  });

  it('formats WCA wide notation (r -> Rw, f -> Fw) cleanly', () => {
    expect(formatAlgString("r U R' U' r' F R F'", true)).toBe("Rw U R' U' Rw' F R F'");
    expect(formatAlgString("r U R' U' r' F R F'", false)).toBe("r U R' U' r' F R F'");
  });

  it('computes Fluency % and CFOP Insights Goal Splits + Segregated/Linear TPS curves', () => {
    const smoothMoves = Array.from({ length: 10 }, (_, i) => ({
      move: i % 2 === 0 ? 'R' : 'U',
      timestampMs: 1000 + i * 120,
    }));
    expect(computeFluencyPct(smoothMoves)).toBe(100);

    const hesitantMoves = [
      { move: 'R', timestampMs: 1000 },
      { move: 'U', timestampMs: 2500 }, // 1.5s pause!
      { move: "R'", timestampMs: 2650 },
    ];
    expect(computeFluencyPct(hesitantMoves)).toBeLessThan(40);

    const solve: SolveRecord = {
      id: 's1',
      sessionId: 'default',
      timestamp: Date.now(),
      timeMs: 12000,
      penalty: 'none',
      scramble: "R U R' U'",
      isSmartCube: true,
      stm: 58,
      tps: 4.83,
      fluencyPct: 78,
      habitDriftCount: 0,
    };
    const detail: SolveDetailRecord = {
      solveId: 's1',
      moves: smoothMoves,
      phases: [
        {
          phase: 'Cross',
          startMoveIdx: 0,
          endMoveIdx: 2,
          recognitionMs: 100,
          executionMs: 1500,
          durationMs: 1600,
          stm: 8,
          tps: 5,
          moves: ['R', 'U'],
        },
        {
          phase: 'F2L-1',
          startMoveIdx: 2,
          endMoveIdx: 6,
          recognitionMs: 300,
          executionMs: 5700,
          durationMs: 6000,
          stm: 28,
          tps: 4.67,
          moves: ['R', 'U', "R'", "U'"],
        },
        {
          phase: 'OLL',
          startMoveIdx: 6,
          endMoveIdx: 8,
          recognitionMs: 250,
          executionMs: 1650,
          durationMs: 1900,
          stm: 10,
          tps: 5.26,
          moves: ['R', 'U'],
        },
        {
          phase: 'PLL',
          startMoveIdx: 8,
          endMoveIdx: 10,
          recognitionMs: 300,
          executionMs: 2200,
          durationMs: 2500,
          stm: 12,
          tps: 4.8,
          moves: ['R', 'U'],
        },
      ],
      habitFindings: [],
    };

    const insights = computeCfopInsights([solve], new Map([['s1', detail]]));
    expect(insights).not.toBeNull();
    expect(insights!.analyzedCount).toBe(1);
    expect(insights!.stages).toHaveLength(4);
    expect(insights!.tpsCurveSegregated.length).toBe(50);
    expect(insights!.tpsCurveLinear.length).toBe(50);
  });

  it('derives <7s skill-level usage breakdown for catalog algorithm variants', async () => {
    const plls = await loadSubset('PLL');
    const resolved = resolveDirectionalCase(plls[0]!, '0');
    const primary = resolved.variants[0]!;
    expect(primary.skillUsage).toBeDefined();
    expect(primary.skillUsage!.sub7Pct).toBeGreaterThan(0);
    expect(primary.skillUsage!.sub7Pct).toBeLessThanOrEqual(98);
  });
});
