import {
  formatAlg,
  parseAlg,
  type FaceChar,
  type MoveToken,
} from '../cube-engine';

type CubeFrame = Record<FaceChar, FaceChar>;

const FACES: readonly FaceChar[] = ['U', 'R', 'F', 'D', 'L', 'B'];

const IDENTITY_FRAME: CubeFrame = {
  U: 'U',
  R: 'R',
  F: 'F',
  D: 'D',
  L: 'L',
  B: 'B',
};

const Z2_FRAME: CubeFrame = {
  U: 'D',
  D: 'U',
  L: 'R',
  R: 'L',
  F: 'F',
  B: 'B',
};

function rotateFrameOnce(f: CubeFrame, axis: 'x' | 'y' | 'z'): CubeFrame {
  if (axis === 'x') {
    return { U: f.F, B: f.U, D: f.B, F: f.D, R: f.R, L: f.L };
  }
  if (axis === 'y') {
    return { F: f.R, L: f.F, B: f.L, R: f.B, U: f.U, D: f.D };
  }
  return { U: f.L, R: f.U, D: f.R, L: f.D, F: f.F, B: f.B };
}

function rotateFrame(f: CubeFrame, axis: 'x' | 'y' | 'z', count: 1 | 2 | 3): CubeFrame {
  let curr = f;
  for (let i = 0; i < count; i++) {
    curr = rotateFrameOnce(curr, axis);
  }
  return curr;
}

function frameKey(f: CubeFrame): string {
  return `${f.U}${f.R}${f.F}${f.D}${f.L}${f.B}`;
}

/**
 * Generates all 24 proper 3D rotational orientations of a 3×3 cube (`SO(3)`),
 * prioritizing CFOP Yellow-top (`z2`) first and Playground White-top (`identity`) second.
 */
function buildAll24Orientations(): readonly CubeFrame[] {
  const seen = new Set<string>();
  const out: CubeFrame[] = [];
  const queue: CubeFrame[] = [Z2_FRAME, IDENTITY_FRAME];

  for (const seed of queue) {
    const k = frameKey(seed);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(seed);
    }
  }

  let head = 0;
  while (head < out.length) {
    const curr = out[head++]!;
    for (const axis of ['x', 'y', 'z'] as const) {
      const next = rotateFrameOnce(curr, axis);
      const k = frameKey(next);
      if (!seen.has(k)) {
        seen.add(k);
        out.push(next);
      }
    }
  }
  return out;
}

const ALL_24_ORIENTATIONS: readonly CubeFrame[] = buildAll24Orientations();

type QuarterDir = 1 | -1;

type CompiledStep =
  | {
      kind: 'single';
      face: FaceChar;
      dir: QuarterDir;
      displayTokenIdx: number;
    }
  | {
      kind: 'double';
      face: FaceChar;
      displayTokenIdx: number;
    }
  | {
      kind: 'slice-single';
      faceA: FaceChar;
      dirA: QuarterDir;
      faceB: FaceChar;
      dirB: QuarterDir;
      displayTokenIdx: number;
    }
  | {
      kind: 'slice-double';
      faceA: FaceChar;
      faceB: FaceChar;
      displayTokenIdx: number;
    };

function amountToDir(amount: 1 | 3): QuarterDir {
  return amount === 1 ? 1 : -1;
}

function invertAmt(amount: 1 | 2 | 3): 1 | 2 | 3 {
  return amount === 2 ? 2 : amount === 1 ? 3 : 1;
}

function compileAlgorithmSteps(alg: string): {
  displayTokens: string[];
  steps: CompiledStep[];
} {
  const tokens = parseAlg(alg);
  const displayTokens: string[] = [];
  const steps: CompiledStep[] = [];
  let frame: CubeFrame = IDENTITY_FRAME;

  for (const tok of tokens) {
    const { base, amount } = tok;
    const label = formatAlg([tok]);

    if (base === 'x' || base === 'y' || base === 'z') {
      // Rotations have no physical outer-face sensor move; track core frame only
      frame = rotateFrame(frame, base, amount);
      continue;
    }

    const displayTokenIdx = displayTokens.length;
    displayTokens.push(label);

    const pushOuter = (face: FaceChar, amt: 1 | 2 | 3) => {
      if (amt === 2) {
        steps.push({ kind: 'double', face, displayTokenIdx });
      } else {
        steps.push({ kind: 'single', face, dir: amountToDir(amt), displayTokenIdx });
      }
    };

    const pushSlice = (faceA: FaceChar, amtA: 1 | 2 | 3, faceB: FaceChar, amtB: 1 | 2 | 3) => {
      if (amtA === 2 && amtB === 2) {
        steps.push({ kind: 'slice-double', faceA, faceB, displayTokenIdx });
      } else {
        steps.push({
          kind: 'slice-single',
          faceA,
          dirA: amountToDir(amtA as 1 | 3),
          faceB,
          dirB: amountToDir(amtB as 1 | 3),
          displayTokenIdx,
        });
      }
    };

    switch (base) {
      case 'U':
      case 'R':
      case 'F':
      case 'D':
      case 'L':
      case 'B':
        pushOuter(frame[base], amount);
        break;
      case 'r':
        pushOuter(frame.L, amount);
        frame = rotateFrame(frame, 'x', amount);
        break;
      case 'l':
        pushOuter(frame.R, amount);
        frame = rotateFrame(frame, 'x', invertAmt(amount));
        break;
      case 'u':
        pushOuter(frame.D, amount);
        frame = rotateFrame(frame, 'y', amount);
        break;
      case 'd':
        pushOuter(frame.U, amount);
        frame = rotateFrame(frame, 'y', invertAmt(amount));
        break;
      case 'f':
        pushOuter(frame.B, amount);
        frame = rotateFrame(frame, 'z', amount);
        break;
      case 'b':
        pushOuter(frame.F, amount);
        frame = rotateFrame(frame, 'z', invertAmt(amount));
        break;
      case 'M': {
        const opp = invertAmt(amount);
        pushSlice(frame.L, opp, frame.R, amount);
        frame = rotateFrame(frame, 'x', opp);
        break;
      }
      case 'E': {
        const opp = invertAmt(amount);
        pushSlice(frame.D, opp, frame.U, amount);
        frame = rotateFrame(frame, 'y', opp);
        break;
      }
      case 'S': {
        const opp = invertAmt(amount);
        pushSlice(frame.F, opp, frame.B, amount);
        frame = rotateFrame(frame, 'z', amount);
        break;
      }
    }
  }

  return { displayTokens, steps };
}

function mapStepToOrientation(step: CompiledStep, orient: CubeFrame): CompiledStep {
  switch (step.kind) {
    case 'single':
      return { ...step, face: orient[step.face] };
    case 'double':
      return { ...step, face: orient[step.face] };
    case 'slice-single':
      return {
        ...step,
        faceA: orient[step.faceA],
        faceB: orient[step.faceB],
      };
    case 'slice-double':
      return {
        ...step,
        faceA: orient[step.faceA],
        faceB: orient[step.faceB],
      };
  }
}

interface ActiveCandidate {
  orientationIdx: number;
  stepIdx: number;
  startTimestampMs: number;
  lastMoveTimestampMs: number;
  /** Sub-step progress for double turns & slice moves */
  halfDir: 0 | 1 | -1;
  doneA: boolean;
  doneB: boolean;
  countA: 0 | 1 | 2;
  dirA: 0 | 1 | -1;
  countB: 0 | 1 | 2;
  dirB: 0 | 1 | -1;
  quarterCount: number;
}

export interface DrillProgressSnapshot {
  displayTokens: readonly string[];
  completedTokens: number;
  totalTokens: number;
  /** 0..1 smooth progress including partial double/slice moves */
  progressRatio: number;
  inProgress: boolean;
  activeStartMs: number | null;
}

export interface CompletedDrillRep {
  executionMs: number;
  stm: number;
  tps: number;
  startedAtMs: number;
  completedAtMs: number;
}

export interface DrillMovePushResult {
  completedRep: CompletedDrillRep | null;
  progress: DrillProgressSnapshot;
}

const MAX_INTRA_ALG_PAUSE_MS = 5_000;

function expandIncomingToQuarterTurns(moveStr: string): { face: FaceChar; dir: QuarterDir }[] {
  const tokens: MoveToken[] = parseAlg(moveStr);
  const out: { face: FaceChar; dir: QuarterDir }[] = [];
  for (const tok of tokens) {
    if (!FACES.includes(tok.base as FaceChar)) continue;
    const face = tok.base as FaceChar;
    if (tok.amount === 2) {
      out.push({ face, dir: 1 }, { face, dir: 1 });
    } else {
      out.push({ face, dir: tok.amount === 1 ? 1 : -1 });
    }
  }
  return out;
}

function advanceCandidate(
  cand: ActiveCandidate,
  steps: readonly CompiledStep[],
  face: FaceChar,
  dir: QuarterDir,
  timestampMs: number,
): ActiveCandidate | null {
  const step = steps[cand.stepIdx];
  if (!step) return null;

  const base: ActiveCandidate = {
    ...cand,
    lastMoveTimestampMs: timestampMs,
    quarterCount: cand.quarterCount + 1,
  };

  switch (step.kind) {
    case 'single': {
      if (face !== step.face || dir !== step.dir) return null;
      return {
        ...base,
        stepIdx: cand.stepIdx + 1,
        halfDir: 0,
        doneA: false,
        doneB: false,
        countA: 0,
        dirA: 0,
        countB: 0,
        dirB: 0,
      };
    }
    case 'double': {
      if (face !== step.face) return null;
      if (cand.halfDir === 0) {
        return { ...base, halfDir: dir };
      }
      if (dir !== cand.halfDir) return null;
      return {
        ...base,
        stepIdx: cand.stepIdx + 1,
        halfDir: 0,
      };
    }
    case 'slice-single': {
      let { doneA, doneB } = cand;
      if (!doneA && face === step.faceA && dir === step.dirA) {
        doneA = true;
      } else if (!doneB && face === step.faceB && dir === step.dirB) {
        doneB = true;
      } else {
        return null;
      }
      if (doneA && doneB) {
        return {
          ...base,
          stepIdx: cand.stepIdx + 1,
          doneA: false,
          doneB: false,
        };
      }
      return { ...base, doneA, doneB };
    }
    case 'slice-double': {
      let { countA, dirA, countB, dirB } = cand;
      if (face === step.faceA && countA < 2 && (dirA === 0 || dirA === dir)) {
        dirA = dir;
        countA = (countA + 1) as 1 | 2;
      } else if (face === step.faceB && countB < 2 && (dirB === 0 || dirB === dir)) {
        dirB = dir;
        countB = (countB + 1) as 1 | 2;
      } else {
        return null;
      }
      if (countA === 2 && countB === 2) {
        return {
          ...base,
          stepIdx: cand.stepIdx + 1,
          countA: 0,
          dirA: 0,
          countB: 0,
          dirB: 0,
        };
      }
      return { ...base, countA, dirA, countB, dirB };
    }
  }
}

/**
 * State-agnostic muscle-memory Drill sequence matcher for GAN i4 smart cubes:
 * - Works from **ANY** cube state (solved, scrambled, mid-cycle, rotated) with ZERO setup scramble!
 * - Matches the target algorithm across all 24 3D hold orientations (`SO(3)`), accepting:
 *   - Both `X2` and `X2'` (`X + X` or `X' + X'`) for double turns,
 *   - Arbitrary arrival order for simultaneous opposite-face `M / E / S` slice moves,
 *   - Wide moves (`r/l/u/d/f/b`) and rotations (`x/y/z`) mapped into physical GAN i4 outer turns.
 * - Measures **pure execution time only** (`lastMoveTs - firstMoveTs`, `recognitionMs = 0`) so
 *   pauses between reps NEVER pollute rep times or averages!
 */
export class DrillSequenceTracker {
  private readonly displayTokens: readonly string[];
  private readonly orientedSteps: readonly (readonly CompiledStep[])[];
  private readonly stm: number;
  private candidates: ActiveCandidate[] = [];

  constructor(algMoves: string, expectedStm?: number) {
    const compiled = compileAlgorithmSteps(algMoves);
    this.displayTokens = compiled.displayTokens;
    this.orientedSteps = ALL_24_ORIENTATIONS.map((orient) =>
      compiled.steps.map((s) => mapStepToOrientation(s, orient)),
    );
    this.stm = Math.max(1, expectedStm ?? compiled.displayTokens.length);
  }

  reset(): DrillProgressSnapshot {
    this.candidates = [];
    return this.getProgress();
  }

  getDisplayTokens(): readonly string[] {
    return this.displayTokens;
  }

  pushMove(moveStr: string, timestampMs = Date.now()): DrillMovePushResult {
    const totalSteps = this.orientedSteps[0]?.length ?? 0;
    if (totalSteps === 0) {
      return { completedRep: null, progress: this.getProgress() };
    }

    const quarterTurns = expandIncomingToQuarterTurns(moveStr);
    let completedRep: CompletedDrillRep | null = null;

    for (const qt of quarterTurns) {
      const nextCandidates: ActiveCandidate[] = [];
      let bestCompleted: ActiveCandidate | null = null;

      // 1. Advance existing partial attempts (dropping timed-out or mismatched branches)
      for (const cand of this.candidates) {
        if (timestampMs - cand.lastMoveTimestampMs > MAX_INTRA_ALG_PAUSE_MS) {
          continue;
        }
        const steps = this.orientedSteps[cand.orientationIdx]!;
        const advanced = advanceCandidate(cand, steps, qt.face, qt.dir, timestampMs);
        if (!advanced) continue;

        if (advanced.stepIdx >= totalSteps) {
          if (
            !bestCompleted ||
            advanced.startTimestampMs > bestCompleted.startTimestampMs ||
            (advanced.startTimestampMs === bestCompleted.startTimestampMs &&
              advanced.orientationIdx < bestCompleted.orientationIdx)
          ) {
            bestCompleted = advanced;
          }
        } else {
          nextCandidates.push(advanced);
        }
      }

      // 2. Also allow starting a fresh rep on this move across all 24 orientations
      //    (so a typo mid-alg or an extra AUF between reps recovers seamlessly on the very next turn!)
      if (!bestCompleted) {
        for (let oIdx = 0; oIdx < this.orientedSteps.length; oIdx++) {
          const steps = this.orientedSteps[oIdx]!;
          const fresh: ActiveCandidate = {
            orientationIdx: oIdx,
            stepIdx: 0,
            startTimestampMs: timestampMs,
            lastMoveTimestampMs: timestampMs,
            halfDir: 0,
            doneA: false,
            doneB: false,
            countA: 0,
            dirA: 0,
            countB: 0,
            dirB: 0,
            quarterCount: 0,
          };
          const advanced = advanceCandidate(fresh, steps, qt.face, qt.dir, timestampMs);
          if (!advanced) continue;

          if (advanced.stepIdx >= totalSteps) {
            if (!bestCompleted || advanced.orientationIdx < bestCompleted.orientationIdx) {
              bestCompleted = advanced;
            }
          } else {
            nextCandidates.push(advanced);
          }
        }
      }

      if (bestCompleted) {
        // Non-overlapping rep boundary: clear partial attempts so rep #N+1 starts clean!
        this.candidates = [];
        const executionMs = Math.max(40, Math.round(timestampMs - bestCompleted.startTimestampMs));
        const tps = Number((this.stm / (executionMs / 1000)).toFixed(2));
        completedRep = {
          executionMs,
          stm: this.stm,
          tps,
          startedAtMs: bestCompleted.startTimestampMs,
          completedAtMs: timestampMs,
        };
      } else {
        // Deduplicate candidates sharing identical (orientationIdx, stepIdx, sub-state),
        // keeping the newest startTimestampMs for crisp execution timing
        const dedup = new Map<string, ActiveCandidate>();
        for (const c of nextCandidates) {
          const key = `${c.orientationIdx}:${c.stepIdx}:${c.halfDir}:${c.doneA ? 1 : 0}:${c.doneB ? 1 : 0}:${c.countA}:${c.dirA}:${c.countB}:${c.dirB}`;
          const prev = dedup.get(key);
          if (!prev || c.startTimestampMs > prev.startTimestampMs) {
            dedup.set(key, c);
          }
        }
        this.candidates = Array.from(dedup.values());
      }
    }

    return {
      completedRep,
      progress: this.getProgress(),
    };
  }

  getProgress(): DrillProgressSnapshot {
    const totalTokens = this.displayTokens.length;
    if (totalTokens === 0 || this.candidates.length === 0) {
      return {
        displayTokens: this.displayTokens,
        completedTokens: 0,
        totalTokens,
        progressRatio: 0,
        inProgress: false,
        activeStartMs: null,
      };
    }

    // Pick candidate with deepest progress; break ties by preferring canonical CFOP orientation (lowest orientationIdx)
    let best = this.candidates[0]!;
    for (let i = 1; i < this.candidates.length; i++) {
      const c = this.candidates[i]!;
      if (
        c.stepIdx > best.stepIdx ||
        (c.stepIdx === best.stepIdx && c.quarterCount > best.quarterCount) ||
        (c.stepIdx === best.stepIdx &&
          c.quarterCount === best.quarterCount &&
          c.orientationIdx < best.orientationIdx)
      ) {
        best = c;
      }
    }

    const steps = this.orientedSteps[best.orientationIdx]!;
    const completedTokens = best.stepIdx;
    let subFrac = 0;
    const currStep = steps[best.stepIdx];
    if (currStep) {
      if (currStep.kind === 'double' && best.halfDir !== 0) subFrac = 0.5;
      else if (currStep.kind === 'slice-single' && (best.doneA || best.doneB)) subFrac = 0.5;
      else if (currStep.kind === 'slice-double') subFrac = (best.countA + best.countB) / 4;
    }

    return {
      displayTokens: this.displayTokens,
      completedTokens,
      totalTokens,
      progressRatio: Math.min(1, (completedTokens + subFrac) / totalTokens),
      inProgress: best.quarterCount > 0,
      activeStartMs: best.startTimestampMs,
    };
  }
}
