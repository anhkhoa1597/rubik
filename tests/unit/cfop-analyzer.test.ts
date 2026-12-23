import { describe, expect, it } from 'vitest';
import {
  formatAlg,
  invertAlg,
  parseAlg,
} from '../../src/modules/cube-engine';
import {
  buildCaseLookupIndex,
  loadCoreSubsets,
  resolveDirectionalCase,
} from '../../src/modules/alg-catalog';
import {
  analyzeSolveWithHabits,
  evaluateHabitVerdict,
  splitCfopPhases,
  type SavedAlgTarget,
} from '../../src/modules/cfop-analyzer';
import { type TimedMove } from '../../src/modules/storage-backup';

function toQuarterTimedMoves(alg: string, startMs = 0, stepMs = 100): TimedMove[] {
  const tokens = parseAlg(alg);
  const out: TimedMove[] = [];
  let ts = startMs;
  for (const t of tokens) {
    if (t.amount === 2) {
      out.push({ move: t.base, timestampMs: ts });
      ts += stepMs;
      out.push({ move: t.base, timestampMs: ts });
      ts += stepMs;
    } else {
      out.push({ move: t.amount === 3 ? `${t.base}'` : t.base, timestampMs: ts });
      ts += stepMs;
    }
  }
  return out;
}

describe('cfop-analyzer: Habit-Breaker Decision Engine', () => {
  it('returns matched when user executes their saved algorithm (modulo AUF)', () => {
    const verdict = evaluateHabitVerdict({
      actualMoves: ['U', 'R', 'U', "R'", "U'", "R'", 'F', 'R2', "U'", "R'", "U'", 'R', 'U', "R'", "F'", "U'"],
      actualTimeMs: 1100,
      savedAlgMoves: "R U R' U' R' F R2 U' R' U' R U R' F'",
      savedAlgStm: 14,
      baselineExecMs: 1200,
      phaseMerged: false,
    });
    expect(verdict.verdict).toBe('matched');
    expect(verdict.queuedForSrs).toBe(false);
  });

  it('rewards better/shorter or faster improvisations without forcing SRS review', () => {
    const shorter = evaluateHabitVerdict({
      actualMoves: ['L', "U'", "L'"],
      actualTimeMs: 650,
      savedAlgMoves: "L U' L' U L U' L'",
      savedAlgStm: 7,
      baselineExecMs: 900,
      phaseMerged: false,
    });
    expect(shorter.verdict).toBe('better_than_saved');
    expect(shorter.queuedForSrs).toBe(false);

    const multislot = evaluateHabitVerdict({
      actualMoves: ['R', 'U', "R'", 'U', 'L', "U'", "L'", 'U', 'R'],
      actualTimeMs: 1400,
      savedAlgMoves: "R U R'",
      savedAlgStm: 3,
      baselineExecMs: 700,
      phaseMerged: true,
    });
    expect(multislot.verdict).toBe('better_than_saved');
    expect(multislot.queuedForSrs).toBe(false);
  });

  it('flags old-habit drift and queues for SRS when execution uses more moves or is slower', () => {
    const moreMoves = evaluateHabitVerdict({
      actualMoves: ['R', 'U', "R'", "U'", 'R', 'U', "R'", "U'", 'R', 'U', "R'"],
      actualTimeMs: 1050,
      savedAlgMoves: "L U' L' U L U' L'",
      savedAlgStm: 7,
      baselineExecMs: 1000,
      phaseMerged: false,
      stmThreshold: 1,
      timePctThreshold: 15,
    });
    expect(moreMoves.verdict).toBe('habit_drift');
    expect(moreMoves.queuedForSrs).toBe(true);
    expect(moreMoves.stmDelta).toBe(4);

    const slower = evaluateHabitVerdict({
      actualMoves: ['R', "U'", "R'", 'U', 'R', 'U2', "R'"],
      actualTimeMs: 1500,
      savedAlgMoves: "L U' L' U L U' L'",
      savedAlgStm: 7,
      baselineExecMs: 1000,
      phaseMerged: false,
      stmThreshold: 1,
      timePctThreshold: 15,
    });
    expect(slower.verdict).toBe('habit_drift');
    expect(slower.queuedForSrs).toBe(true);
    expect(slower.timeDeltaMs).toBe(500);
  });
});

describe('cfop-analyzer: 4-direction phase splitting & end-to-end habit analysis', () => {
  it('splits a full CFOP solve into F2L, OLL, and PLL phases and identifies exact cases', async () => {
    const core = await loadCoreSubsets();
    const index = buildCaseLookupIndex(core);

    const ollCase = core.find((c) => c.subset === 'OLL' && c.name === 'OLL 27')!; // Sune
    const pllCase = core.find((c) => c.subset === 'PLL' && /T perm/i.test(c.name))!;
    const f2lBl = resolveDirectionalCase(
      core.find((c) => c.subset === 'F2L' && c.name === 'F2L 1')!,
      'BL',
    );
    const ollAlg = resolveDirectionalCase(ollCase, '0').variants[0]!.moves;
    const pllAlg = resolveDirectionalCase(pllCase, '0').variants[0]!.moves;
    const f2lBlAlg = f2lBl.variants[0]!.moves;

    // Construct exact solve: F2L-BL -> OLL 27 -> PLL T-Perm
    const fullSolution = `${f2lBlAlg} ${ollAlg} ${pllAlg}`;
    const scramble = formatAlg(invertAlg(fullSolution));
    const timedMoves = toQuarterTimedMoves(fullSolution, 500, 90);

    const result = splitCfopPhases({
      scramble,
      moves: timedMoves,
      crossColorMode: 'dual',
      lookupIndex: index,
    });

    const phaseNames = result.phases.map((p) => p.phase);
    expect(phaseNames).toContain('OLL');
    expect(phaseNames).toContain('PLL');

    const ollPhase = result.phases.find((p) => p.phase === 'OLL');
    const pllPhase = result.phases.find((p) => p.phase === 'PLL');
    const f2lPhase = result.phases.find((p) => p.phase.startsWith('F2L'));

    expect(ollPhase?.caseId).toBe(ollCase.id);
    expect(pllPhase?.caseId).toBe(pllCase.id);
    expect(f2lPhase?.direction).toBe('BL');
  });

  it('flags habit_drift on a real solve when user solves PLL T-perm with an inefficient old habit', async () => {
    const core = await loadCoreSubsets();
    const index = buildCaseLookupIndex(core);
    const pllCase = core.find((c) => c.subset === 'PLL' && /T perm/i.test(c.name))!;
    const pll0 = resolveDirectionalCase(pllCase, '0');
    const savedAlg = pll0.variants[0]!.moves;

    // User executes an inefficient 2-look/extra-move habit that still solves T-Perm (U + U' padding + T-Perm + extra redundant loop)
    const inefficientSolve = `R U R' U' R U R' U' R U R' U' R U R' U' R U R' U' R U R' U' ${savedAlg}`;
    const scramble = pll0.setup;
    const timedMoves = toQuarterTimedMoves(inefficientSolve, 300, 110);

    const savedTargets = new Map<string, SavedAlgTarget>([
      [
        pll0.directionalId,
        {
          directionalId: pll0.directionalId,
          caseId: pllCase.id,
          direction: '0',
          moves: savedAlg,
          stm: pll0.variants[0]!.stm,
          baselineExecMs: 1400,
        },
      ],
    ]);

    const analyzed = analyzeSolveWithHabits({
      scramble,
      moves: timedMoves,
      crossColorMode: 'dual',
      lookupIndex: index,
      savedTargets,
    });

    expect(analyzed.habitFindings.length).toBeGreaterThanOrEqual(1);
    const pllFinding = analyzed.habitFindings.find((f) => f.caseId === pllCase.id);
    expect(pllFinding?.verdict).toBe('habit_drift');
    expect(pllFinding?.queuedForSrs).toBe(true);
  });

  it('accurately splits real White-cross X-Cross + 3 adjacent F2L slots without falsely merging slots or calling X-Cross a blunder', async () => {
    const core = await loadCoreSubsets();
    const index = buildCaseLookupIndex(core);

    // Exact 51-move solve from user screenshot (White cross on bottom, Yellow on top):
    // X-Cross (Cross + FL): F' L U2 R2 F2 L F L' U' L F2 L'
    // F2L-2 (BL, F2L 3):    U2 B' U' B
    // F2L-3 (BR, F2L 4):    U2 B U B'   (B temporarily lifts BL while cross is broken!)
    // F2L-4 (FR, F2L 21):   U R U R' U R U' R' (R temporarily lifts BR while cross is broken!)
    // OLL (OLL 25):         U R' F R B' R' F' R B
    // PLL (Jb perm):        R U R' F' R U R' U' R' F R2 U' R' U2
    const humanSolution =
      "F' L U2 R2 F2 L F L' U' L F2 L' U2 B' U' B U2 B U B' U R U R' U R U' R' U R' F R B' R' F' R B R U R' F' R U R' U' R' F R2 U' R' U2";

    // Convert into physical GAN i4 hardware moves (White=U, Yellow=D -> z2 inverse map: U<->D, R<->L)
    const z2Map: Record<string, string> = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'F', B: 'B' };
    const toHardwareAlg = (alg: string) =>
      parseAlg(alg)
        .map((t) => `${z2Map[t.base] ?? t.base}${t.amount === 2 ? '2' : t.amount === 3 ? "'" : ''}`)
        .join(' ');

    const hwSolution = toHardwareAlg(humanSolution);
    const hwScramble = formatAlg(invertAlg(hwSolution));
    const timedMoves = toQuarterTimedMoves(hwSolution, 1000, 120);

    const result = splitCfopPhases({
      scramble: hwScramble,
      moves: timedMoves,
      crossColorMode: 'white',
      lookupIndex: index,
    });

    expect(result.crossOrientation).toBe('U');
    expect(result.phases.map((p) => p.phase)).toEqual([
      'Cross',
      'F2L-2',
      'F2L-3',
      'F2L-4',
      'OLL',
      'PLL',
    ]);

    const cross = result.phases[0]!;
    expect(cross.phaseMerged).toBe(true);
    expect(cross.stm).toBe(12);
    expect(cross.qualityTag).toBe('brilliant');
    expect(cross.qualityTag).not.toBe('blunder');

    const slot2 = result.phases[1]!;
    expect(slot2.direction).toBe('BL');
    expect(slot2.phaseMerged).toBe(false);
    expect(slot2.stm).toBe(4);
    expect(slot2.caseId).toBe('F2L-3');
    expect(slot2.slotColors).toEqual(['#3B82F6', '#EF4444']); // Blue + Red on White-bottom cube

    const slot3 = result.phases[2]!;
    expect(slot3.direction).toBe('BR');
    expect(slot3.phaseMerged).toBe(false);
    expect(slot3.stm).toBe(4);
    expect(slot3.caseId).toBe('F2L-4');
    expect(slot3.slotColors).toEqual(['#3B82F6', '#F97316']); // Blue + Orange on White-bottom cube

    const slot4 = result.phases[3]!;
    expect(slot4.direction).toBe('FR');
    expect(slot4.phaseMerged).toBe(false);
    expect(slot4.stm).toBe(8);
    expect(slot4.caseId).toBe('F2L-21');
    expect(slot4.slotColors).toEqual(['#22C55E', '#F97316']); // Green + Orange on White-bottom cube

    const oll = result.phases[4]!;
    expect(oll.caseId).toBe('OLL-25');

    const pll = result.phases[5]!;
    expect(pll.caseId).toMatch(/Jb/i);
  });

  it('keeps all 4 standard F2L slots cleanly separated even when every subsequent trigger lifts an adjacent solved slot', async () => {
    const core = await loadCoreSubsets();
    const index = buildCaseLookupIndex(core);

    // Cross (D) + FL (L' U' L) + BL (U2 B' U' B) + BR (U2 B U B') + FR (U R U' R') + OLL 27 (R U R' U R U2 R')
    const fullSolve = "D L' U' L U2 B' U' B U2 B U B' U R U' R' R U R' U R U2 R'";
    const scramble = formatAlg(invertAlg(fullSolve));
    const timedMoves = toQuarterTimedMoves(fullSolve, 500, 100);

    const result = splitCfopPhases({
      scramble,
      moves: timedMoves,
      crossColorMode: 'dual',
      lookupIndex: index,
    });

    const f2lPhases = result.phases.filter((p) => p.phase.startsWith('F2L'));
    expect(f2lPhases.map((p) => p.phase)).toEqual(['F2L-1', 'F2L-2', 'F2L-3', 'F2L-4']);
    expect(f2lPhases.map((p) => p.direction)).toEqual(['FL', 'BL', 'BR', 'FR']);
    expect(f2lPhases.every((p) => !p.phaseMerged)).toBe(true);
    expect(f2lPhases.every((p) => Boolean(p.caseId))).toBe(true);
  });
});
