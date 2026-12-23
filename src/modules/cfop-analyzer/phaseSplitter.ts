import {
  SOLVED_FACELETS,
  applyAlg,
  applyMove,
  collapsePhysicalMoves,
  countStm,
  formatAlg,
  parseAlg,
  simplifyAlg,
  type BaseMove,
  type SlotDirection,
} from '../cube-engine';
import {
  SLOT_DIRECTIONS,
  getF2lSlotSignature,
  getLastLayerSignature,
  getOllMask,
  getPllAngleSignature,
  isCrossSolvedOnD,
  isF2lSlotSolved,
  isLastLayerSolvedModuloAuf,
  isOllSolvedOnU,
} from '../alg-catalog';
import {
  type CrossColorMode,
  type HabitFindingRecord,
  type PhaseQualityTag,
  type TimedGyroFrame,
  type TimedMove,
} from '../storage-backup';
import { evaluateHabitVerdict } from './habitBreaker';
import {
  type AnalyzeSolveInput,
  type AnalyzeSolveResult,
  type ExtendedPhaseBreakdown,
  type PhaseSplitInput,
  type PhaseSplitResult,
} from './types';

type FrameId = 'D' | 'U' | 'F' | 'B' | 'R' | 'L';

// Maps a move executed in standard URFDLB frame into the rotated frame where cross face sits on D
const FRAME_FACE_MAP: Record<FrameId, Record<'U' | 'R' | 'F' | 'D' | 'L' | 'B', 'U' | 'R' | 'F' | 'D' | 'L' | 'B'>> = {
  D: { U: 'U', R: 'R', F: 'F', D: 'D', L: 'L', B: 'B' }, // identity (D on bottom)
  U: { U: 'D', D: 'U', L: 'R', R: 'L', F: 'F', B: 'B' }, // z2 (White U on bottom)
  F: { F: 'D', B: 'U', U: 'F', D: 'B', R: 'R', L: 'L' }, // x'
  B: { B: 'D', F: 'U', U: 'B', D: 'F', R: 'R', L: 'L' }, // x
  R: { R: 'D', L: 'U', U: 'R', D: 'L', F: 'F', B: 'B' }, // z
  L: { L: 'D', R: 'U', U: 'L', D: 'R', F: 'F', B: 'B' }, // z'
};

function remapMoveForFrame(move: string, frame: FrameId): string {
  if (frame === 'D') return move;
  const parsed = parseAlg(move)[0];
  if (!parsed) return move;
  const upper = parsed.base.toUpperCase();
  if (upper in FRAME_FACE_MAP[frame]) {
    const mapped = FRAME_FACE_MAP[frame][upper as 'U' | 'R' | 'F' | 'D' | 'L' | 'B'];
    const base = (parsed.base === upper ? mapped : mapped.toLowerCase()) as BaseMove;
    const suffix = parsed.amount === 2 ? '2' : parsed.amount === 3 ? "'" : '';
    return `${base}${suffix}`;
  }
  return move;
}

function remapAlgForFrame(alg: string, frame: FrameId): string {
  if (frame === 'D') return alg;
  return parseAlg(alg)
    .map((t) => {
      const s = t.amount === 2 ? '2' : t.amount === 3 ? "'" : '';
      return remapMoveForFrame(`${t.base}${s}`, frame);
    })
    .join(' ');
}

function allFourF2lSolved(facelets: string): boolean {
  return (
    isCrossSolvedOnD(facelets) &&
    SLOT_DIRECTIONS.every((slot) => isF2lSlotSolved(facelets, slot))
  );
}

const PHYSICAL_FACE_HEX: Record<'U' | 'R' | 'F' | 'D' | 'L' | 'B', string> = {
  U: '#FFFFFF', // White
  D: '#FACC15', // Yellow
  F: '#22C55E', // Green
  B: '#3B82F6', // Blue
  R: '#EF4444', // Red
  L: '#F97316', // Orange
};

/**
 * Returns the real physical side-sticker hex colors for an F2L slot given the cross frame
 * (e.g. when White cross is on D via z2, frame R = physical Orange and frame L = physical Red).
 */
function getSlotPairColors(frame: FrameId, slot: SlotDirection): [string, string] {
  const map = FRAME_FACE_MAP[frame];
  const invert = (target: 'F' | 'R' | 'B' | 'L'): 'U' | 'R' | 'F' | 'D' | 'L' | 'B' => {
    for (const [phys, mapped] of Object.entries(map) as [
      'U' | 'R' | 'F' | 'D' | 'L' | 'B',
      'U' | 'R' | 'F' | 'D' | 'L' | 'B',
    ][]) {
      if (mapped === target) return phys;
    }
    return target;
  };
  const fHex = PHYSICAL_FACE_HEX[invert('F')];
  const bHex = PHYSICAL_FACE_HEX[invert('B')];
  const rHex = PHYSICAL_FACE_HEX[invert('R')];
  const lHex = PHYSICAL_FACE_HEX[invert('L')];
  switch (slot) {
    case 'FR':
      return [fHex, rHex];
    case 'FL':
      return [fHex, lHex];
    case 'BR':
      return [bHex, rHex];
    case 'BL':
      return [bHex, lHex];
  }
}

function findPostPreAufIndex(
  moves: readonly TimedMove[],
  startIdx: number,
  endIdx: number,
): number {
  let i = startIdx;
  while (i < endIdx) {
    const base = moves[i]?.move[0];
    if (base !== 'U') break;
    i++;
  }
  return i < endIdx ? i : startIdx;
}

function lookupF2lCaseForWindow(
  lookupIndex: PhaseSplitInput['lookupIndex'],
  states: readonly string[],
  moves: readonly TimedMove[],
  startIdx: number,
  endIdx: number,
  slot: SlotDirection,
) {
  const postAufIdx = findPostPreAufIndex(moves, startIdx, endIdx);
  const candidates = [];

  // 1. State right after the user's actual leading pre-AUF (e.g. U2 before B' U' B -> F2L 3)
  const afterAufHit = lookupIndex.lookupF2l(getF2lSlotSignature(states[postAufIdx]!, slot));
  if (afterAufHit) candidates.push(afterAufHit);

  // 2. State at startIdx (catches canonical F2L cases whose base alg begins with U, e.g. F2L 21)
  if (postAufIdx !== startIdx) {
    const startHit = lookupIndex.lookupF2l(getF2lSlotSignature(states[startIdx]!, slot));
    if (startHit) candidates.push(startHit);
  }

  // 3. Fallback across remaining U-rotations so any pre-AUF offset still resolves
  for (const auf of ['U', 'U2', "U'"] as const) {
    const rotHit = lookupIndex.lookupF2l(
      getF2lSlotSignature(applyMove(states[startIdx]!, auf), slot),
    );
    if (rotHit) candidates.push(rotHit);
  }

  if (candidates.length === 0) return null;
  // Standard F2L is canonical and unique modulo U-AUF; only return AF2L when no standard F2L applies.
  return candidates.find((c) => c.subset === 'F2L') ?? candidates[0]!;
}

/**
 * Computes execution fluency percentage (10..100%) from a timestamped move stream.
 * Inter-move pauses beyond 260ms count as hesitation overhead against active turning time.
 */
export function computeFluencyPct(moves: readonly TimedMove[]): number {
  if (moves.length <= 1) return 100;
  const totalSpan = Math.max(
    1,
    moves[moves.length - 1]!.timestampMs - moves[0]!.timestampMs,
  );
  let pauseMs = 0;
  for (let i = 1; i < moves.length; i++) {
    const gap = Math.max(0, moves[i]!.timestampMs - moves[i - 1]!.timestampMs);
    if (gap > 260) {
      pauseMs += gap - 200;
    }
  }
  const pct = Math.round(((totalSpan - pauseMs) / totalSpan) * 100);
  return Math.max(10, Math.min(100, pct));
}

function classifyDefaultPhaseQuality(
  phase: ExtendedPhaseBreakdown['phase'],
  stm: number,
  recognitionMs: number,
  fluencyPct: number,
  phaseMerged: boolean,
  xCrossBonusSlots = 0,
): PhaseQualityTag {
  if (phase === 'Cross') {
    if (phaseMerged && xCrossBonusSlots > 0) {
      // X-Cross / XX-Cross solves Cross + F2L pair(s) together
      if (stm <= 12 + xCrossBonusSlots * 4) return 'brilliant';
      if (stm > 13 + xCrossBonusSlots * 6) return 'blunder';
      if (fluencyPct < 55) return 'fumble';
      return 'optimal';
    }
    const preservedBonus = xCrossBonusSlots * 2;
    if (stm > 11 + preservedBonus) return 'blunder';
    if (fluencyPct < 55 || recognitionMs > 1000) return 'fumble';
    if (stm <= 8 + preservedBonus && fluencyPct >= 70) return 'optimal';
    if (stm <= 10 + preservedBonus && fluencyPct >= 88) return 'smooth';
    return 'neutral';
  }
  if (phaseMerged) return 'brilliant';
  if (phase.startsWith('F2L')) {
    if (stm > 13) return 'blunder';
    if (recognitionMs > 850 || fluencyPct < 55) return 'fumble';
    if (recognitionMs <= 160 && stm <= 10 && fluencyPct >= 65) return 'predicted';
    if (stm >= 4 && stm <= 11 && fluencyPct >= 88) return 'smooth';
    if (stm <= 8 && fluencyPct >= 70) return 'optimal';
    return 'neutral';
  }
  // OLL / PLL / ZBLL
  if (recognitionMs > 950 || fluencyPct < 55) return 'fumble';
  if (recognitionMs <= 160 && fluencyPct >= 65) return 'predicted';
  if (stm >= 6 && fluencyPct >= 88) return 'smooth';
  if (fluencyPct >= 74) return 'optimal';
  return 'neutral';
}

function computePhaseMetrics(
  moves: readonly TimedMove[],
  startIdx: number,
  endIdx: number,
  gyroFrames?: readonly TimedGyroFrame[],
): {
  recognitionMs: number;
  executionMs: number;
  durationMs: number;
  stm: number;
  tps: number;
  fluencyPct: number;
  moveStrings: string[];
} {
  const slice = moves.slice(startIdx, endIdx);
  const moveStrings = slice.map((m) => m.move);
  const timestamps = slice.map((m) => m.timestampMs);
  const collapsedSpans = collapsePhysicalMoves(moveStrings, {
    timestampsMs: timestamps,
    collapseSlices: true,
    gyroFrames,
    solveStartTimestampMs: moves[0]?.timestampMs,
  });
  const collapsed = formatAlg(simplifyAlg(collapsedSpans.map((s) => s.token)));
  const stm = countStm(collapsed);

  if (slice.length === 0) {
    return {
      recognitionMs: 0,
      executionMs: 0,
      durationMs: 0,
      stm: 0,
      tps: 0,
      fluencyPct: 100,
      moveStrings: [],
    };
  }

  const firstTs = slice[0]!.timestampMs;
  const lastTs = slice[slice.length - 1]!.timestampMs;
  const prevTs = startIdx > 0 ? moves[startIdx - 1]!.timestampMs : firstTs;

  const recognitionMs = Math.max(0, Math.round(firstTs - prevTs));
  const executionMs = Math.max(slice.length * 40, Math.round(lastTs - firstTs));
  const durationMs = recognitionMs + executionMs;
  const tps = durationMs > 0 ? Number((stm / (durationMs / 1000)).toFixed(2)) : 0;
  const fluencyPct = computeFluencyPct(slice);

  return { recognitionMs, executionMs, durationMs, stm, tps, fluencyPct, moveStrings };
}

function candidateFrames(mode: CrossColorMode): FrameId[] {
  switch (mode) {
    case 'white':
      return ['U', 'D'];
    case 'dual':
      return ['D', 'U'];
    case 'neutral':
      return ['D', 'U', 'F', 'B', 'R', 'L'];
  }
}

const MAX_SINGLE_MOVE_GAP_MS = 60_000;

/**
 * Defense-in-depth timestamp sanitizer ensuring monotonic, jump-free move timestamps
 * so a corrupted or mixed-clock move can never blow up phase durations or fluency.
 */
function sanitizeMoveTimestamps(moves: readonly TimedMove[]): TimedMove[] {
  if (moves.length <= 1) return moves.map((m) => ({ ...m }));
  const out: TimedMove[] = [{ ...moves[0]! }];
  for (let i = 1; i < moves.length; i++) {
    const prev = out[i - 1]!;
    const raw = moves[i]!;
    const rawGap = raw.timestampMs - prev.timestampMs;
    const safeTs =
      Number.isFinite(rawGap) && rawGap >= 0 && rawGap <= MAX_SINGLE_MOVE_GAP_MS
        ? raw.timestampMs
        : prev.timestampMs + 60;
    out.push({ move: raw.move, timestampMs: safeTs });
  }
  return out;
}

function evaluateFrame(
  frame: FrameId,
  input: PhaseSplitInput,
): { score: number; result: PhaseSplitResult } {
  const mappedScramble = remapAlgForFrame(input.scramble, frame);
  const sanitizedMoves = sanitizeMoveTimestamps(input.moves);
  const mappedMoves: TimedMove[] = sanitizedMoves.map((m) => ({
    move: remapMoveForFrame(m.move, frame),
    timestampMs: m.timestampMs,
  }));

  const states: string[] = [applyAlg(SOLVED_FACELETS, mappedScramble)];
  let curr = states[0]!;
  for (const m of mappedMoves) {
    curr = applyMove(curr, m.move);
    states.push(curr);
  }
  const n = mappedMoves.length;

  // Earliest index where Cross + all 4 F2L slots are solved simultaneously
  let f2l4EndIdx = -1;
  for (let i = 0; i <= n; i++) {
    if (allFourF2lSolved(states[i]!)) {
      f2l4EndIdx = i;
      break;
    }
  }

  const phases: ExtendedPhaseBreakdown[] = [];
  let cursor = 0;

  if (f2l4EndIdx >= 0) {
    // Cross end: earliest index <= f2l4EndIdx where D-cross is solved
    let crossEndIdx = 0;
    if (!isCrossSolvedOnD(states[0]!)) {
      for (let i = 1; i <= f2l4EndIdx; i++) {
        if (isCrossSolvedOnD(states[i]!)) {
          crossEndIdx = i;
          break;
        }
      }
    }

    // Evaluate F2L slot completion ONLY at cross-intact checkpoints.
    // Checking raw intermediate indices breaks whenever a later slot trigger
    // temporarily lifts an adjacent already-solved slot (e.g. B lifts BL while
    // inserting BR, or R lifts BR while inserting FR), falsely merging slots.
    const crossCheckpoints: number[] = [];
    for (let i = crossEndIdx; i <= f2l4EndIdx; i++) {
      if (isCrossSolvedOnD(states[i]!)) {
        crossCheckpoints.push(i);
      }
    }

    const xCrossSlots: SlotDirection[] = [];
    const slotLocks: { slot: SlotDirection; lockIdx: number }[] = [];
    for (const slot of SLOT_DIRECTIONS) {
      let lastUnsolvedCpIdx = -1;
      for (let ci = crossCheckpoints.length - 1; ci >= 0; ci--) {
        if (!isF2lSlotSolved(states[crossCheckpoints[ci]!]!, slot)) {
          lastUnsolvedCpIdx = ci;
          break;
        }
      }
      if (lastUnsolvedCpIdx === -1) {
        // Solved by crossEndIdx and preserved across every cross-intact checkpoint
        xCrossSlots.push(slot);
      } else {
        const lockIdx = crossCheckpoints[lastUnsolvedCpIdx + 1] ?? f2l4EndIdx;
        slotLocks.push({ slot, lockIdx });
      }
    }

    slotLocks.sort((a, b) => a.lockIdx - b.lockIdx);

    const genuineXCrossCount = xCrossSlots.filter(
      (slot) => !isF2lSlotSolved(states[0]!, slot),
    ).length;
    const isXCross = crossEndIdx > 0 && genuineXCrossCount > 0;

    if (crossEndIdx > 0) {
      const m = computePhaseMetrics(mappedMoves, 0, crossEndIdx, input.gyroFrames);
      phases.push({
        phase: 'Cross',
        startMoveIdx: 0,
        endMoveIdx: crossEndIdx,
        ...m,
        qualityTag: classifyDefaultPhaseQuality(
          'Cross',
          m.stm,
          m.recognitionMs,
          m.fluencyPct,
          isXCross,
          isXCross ? genuineXCrossCount : xCrossSlots.length,
        ),
        moves: m.moveStrings,
        phaseMerged: isXCross,
      });
      cursor = crossEndIdx;
    }

    // Group slot locks that occurred at the exact same cross-intact checkpoint (genuine multislot)
    let pairNum = xCrossSlots.length + 1;
    let idx = 0;
    while (idx < slotLocks.length && pairNum <= 4) {
      const currentLock = slotLocks[idx]!.lockIdx;
      const lockedHere: SlotDirection[] = [];
      while (idx < slotLocks.length && slotLocks[idx]!.lockIdx === currentLock) {
        lockedHere.push(slotLocks[idx]!.slot);
        idx++;
      }

      if (currentLock > cursor) {
        const primarySlot = lockedHere[0]!;
        const matched = lookupF2lCaseForWindow(
          input.lookupIndex,
          states,
          mappedMoves,
          cursor,
          currentLock,
          primarySlot,
        );
        const m = computePhaseMetrics(mappedMoves, cursor, currentLock, input.gyroFrames);
        const phaseName = `F2L-${pairNum}` as 'F2L-1' | 'F2L-2' | 'F2L-3' | 'F2L-4';
        const merged = lockedHere.length > 1;
        phases.push({
          phase: phaseName,
          startMoveIdx: cursor,
          endMoveIdx: currentLock,
          ...m,
          qualityTag: classifyDefaultPhaseQuality(
            phaseName,
            m.stm,
            m.recognitionMs,
            m.fluencyPct,
            merged,
          ),
          slotColors: getSlotPairColors(frame, primarySlot),
          moves: m.moveStrings,
          caseId: matched?.caseId,
          direction: matched?.direction ?? primarySlot,
          directionalId: matched?.directionalId,
          phaseMerged: merged,
        });
        cursor = currentLock;
      }
      pairNum += lockedHere.length;
    }

    // OLL / ZBLL / PLL from f2l4EndIdx..n
    if (f2l4EndIdx < n) {
      cursor = f2l4EndIdx;
      let ollEndIdx = -1;
      for (let i = cursor; i <= n; i++) {
        if (allFourF2lSolved(states[i]!) && isOllSolvedOnU(states[i]!)) {
          ollEndIdx = i;
          break;
        }
      }

      if (ollEndIdx > cursor) {
        // Check if OLL ended directly in solved Last Layer (1-look ZBLL!)
        const solvedDirectly = isLastLayerSolvedModuloAuf(states[ollEndIdx]!);
        const remainingAfterOll = n - ollEndIdx;
        const ollPostAufIdx = findPostPreAufIndex(mappedMoves, cursor, ollEndIdx);
        const zbllMatch =
          solvedDirectly && remainingAfterOll <= 2
            ? (input.lookupIndex.lookupZbll(getLastLayerSignature(states[ollPostAufIdx]!)) ??
               input.lookupIndex.lookupZbll(getLastLayerSignature(states[cursor]!)))
            : null;

        if (zbllMatch) {
          const m = computePhaseMetrics(mappedMoves, cursor, n, input.gyroFrames);
          phases.push({
            phase: 'ZBLL',
            startMoveIdx: cursor,
            endMoveIdx: n,
            ...m,
            qualityTag: 'brilliant',
            moves: m.moveStrings,
            caseId: zbllMatch.caseId,
            direction: zbllMatch.direction,
            directionalId: zbllMatch.directionalId,
            phaseMerged: true,
          });
          cursor = n;
        } else {
          const ollMatch =
            input.lookupIndex.lookupOll(getOllMask(states[ollPostAufIdx]!)) ??
            input.lookupIndex.lookupOll(getOllMask(states[cursor]!));
          const m = computePhaseMetrics(mappedMoves, cursor, ollEndIdx, input.gyroFrames);
          phases.push({
            phase: 'OLL',
            startMoveIdx: cursor,
            endMoveIdx: ollEndIdx,
            ...m,
            qualityTag: classifyDefaultPhaseQuality('OLL', m.stm, m.recognitionMs, m.fluencyPct, false),
            moves: m.moveStrings,
            caseId: ollMatch?.caseId,
            direction: ollMatch?.direction,
            directionalId: ollMatch?.directionalId,
            phaseMerged: false,
          });
          cursor = ollEndIdx;
        }
      }

      // Remaining moves from cursor..n -> PLL (if not already solved)
      if (cursor < n && !isLastLayerSolvedModuloAuf(states[cursor]!)) {
        const pllPostAufIdx = findPostPreAufIndex(mappedMoves, cursor, n);
        const pllMatch =
          input.lookupIndex.lookupPll(getPllAngleSignature(states[pllPostAufIdx]!)) ??
          input.lookupIndex.lookupPll(getPllAngleSignature(states[cursor]!));
        const m = computePhaseMetrics(mappedMoves, cursor, n);
        phases.push({
          phase: 'PLL',
          startMoveIdx: cursor,
          endMoveIdx: n,
          ...m,
          qualityTag: classifyDefaultPhaseQuality('PLL', m.stm, m.recognitionMs, m.fluencyPct, false),
          moves: m.moveStrings,
          caseId: pllMatch?.caseId,
          direction: pllMatch?.direction,
          directionalId: pllMatch?.directionalId,
          phaseMerged: false,
        });
      }
    }
  }

  const totalSpans = collapsePhysicalMoves(
    mappedMoves.map((m) => m.move),
    {
      timestampsMs: mappedMoves.map((m) => m.timestampMs),
      collapseSlices: true,
      gyroFrames: input.gyroFrames,
      solveStartTimestampMs: mappedMoves[0]?.timestampMs,
    },
  );
  const totalStm = countStm(formatAlg(simplifyAlg(totalSpans.map((s) => s.token))));
  const totalDurationMs =
    n >= 2 ? Math.max(0, Math.round(mappedMoves[n - 1]!.timestampMs - mappedMoves[0]!.timestampMs)) : 0;

  // Score strongly favors frames where F2L finishes before the end of the solve
  // and real CFOP Last Layer / F2L cases are recognized (never upside-down solves).
  const recognizedCount = phases.filter((p) => Boolean(p.caseId)).length;
  const hasLastLayer = phases.some(
    (p) => p.phase === 'OLL' || p.phase === 'PLL' || p.phase === 'ZBLL',
  );
  const f2lEarlyBonus = f2l4EndIdx >= 0 ? (f2l4EndIdx < n ? 200 : 50) : 0;
  const score = f2lEarlyBonus + (hasLastLayer ? 150 : 0) + recognizedCount * 40 + phases.length * 5;

  return {
    score,
    result: {
      crossOrientation: frame,
      phases,
      totalStm,
      totalDurationMs,
      fluencyPct: computeFluencyPct(mappedMoves),
    },
  };
}

export function splitCfopPhases(input: PhaseSplitInput): PhaseSplitResult {
  const frames = candidateFrames(input.crossColorMode);
  let best = evaluateFrame(frames[0]!, input);
  for (let i = 1; i < frames.length; i++) {
    const next = evaluateFrame(frames[i]!, input);
    if (next.score > best.score) {
      best = next;
    }
  }
  // If preferred cross color(s) couldn't identify a valid CFOP Last Layer
  // (e.g. user solved a Green/Blue/Red/Orange cross while crossColorMode was 'white'),
  // check remaining faces so the reconstruction still splits accurately.
  if (best.score < 200 && frames.length < 6) {
    const checked = new Set(frames);
    for (const frame of ['D', 'U', 'F', 'B', 'R', 'L'] as const) {
      if (checked.has(frame)) continue;
      const next = evaluateFrame(frame, input);
      if (next.score > best.score) {
        best = next;
      }
    }
  }
  return best.result;
}

export function analyzeSolveWithHabits(input: AnalyzeSolveInput): AnalyzeSolveResult {
  const split = splitCfopPhases(input);
  const habitFindings: HabitFindingRecord[] = [];
  const defaultTps = input.targetTps ?? 4.5;

  for (const phase of split.phases) {
    if (!phase.caseId || !phase.direction) continue;
    const exactId = phase.directionalId ?? `${phase.caseId}::${phase.direction}`;
    const target = input.savedTargets.get(exactId);
    if (!target) continue;

    const baselineExecMs =
      target.baselineExecMs > 0
        ? target.baselineExecMs
        : Math.round((target.stm / defaultTps) * 1000);

    const isF2lPhase = phase.phase.startsWith('F2L');
    const evaluated = evaluateHabitVerdict({
      actualMoves: phase.moves,
      actualTimeMs: isF2lPhase ? phase.executionMs : phase.durationMs,
      savedAlgMoves: target.moves,
      savedAlgStm: target.stm,
      baselineExecMs,
      phaseMerged: phase.phaseMerged,
      stmThreshold: input.stmThreshold,
      timePctThreshold: input.timePctThreshold,
      ignoreSlowTime: isF2lPhase,
    });

    if (evaluated.verdict === 'better_than_saved') {
      phase.qualityTag = 'brilliant';
    } else if (evaluated.verdict === 'habit_drift') {
      phase.qualityTag =
        evaluated.stmDelta <= 0 && evaluated.slowExecution ? 'fumble' : 'blunder';
    } else if (evaluated.verdict === 'matched' && !evaluated.slowExecution) {
      if (phase.qualityTag !== 'predicted' && phase.qualityTag !== 'smooth') {
        phase.qualityTag = 'optimal';
      }
    }

    habitFindings.push({
      directionalId: target.directionalId,
      caseId: target.caseId,
      direction: target.direction,
      phase: phase.phase,
      verdict: evaluated.verdict,
      actualMoves: phase.moves,
      actualStm: evaluated.actualStm,
      actualTimeMs: phase.durationMs,
      savedAlgMoves: target.moves,
      savedAlgStm: target.stm,
      baselineExecMs,
      stmDelta: evaluated.stmDelta,
      timeDeltaMs: evaluated.timeDeltaMs,
      slowExecution: evaluated.slowExecution,
      queuedForSrs: evaluated.queuedForSrs,
    });
  }

  return {
    ...split,
    habitFindings,
  };
}
