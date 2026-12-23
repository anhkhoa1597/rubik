import {
  SOLVED_FACELETS,
  applyAlg,
  collapsePhysicalMoves,
  countStm,
  expandToPhysicalOuterMoves,
  formatAlg,
  getNormalizedFacelets,
  parseAlg,
  simplifyAlg,
  stripAuf,
} from '../cube-engine';
import {
  type HabitFindingRecord,
  type SrsCardRecord,
  type TrainerDb,
} from '../storage-backup';
import { type HabitVerdictInput, type HabitVerdictResult } from './types';

function collapseQuarterMoves(rawMoves: readonly string[]): string {
  const spans = collapsePhysicalMoves(rawMoves, { collapseSlices: true });
  return formatAlg(simplifyAlg(spans.map((s) => s.token)));
}

function normalizeForComparison(alg: string): string {
  const tokens = simplifyAlg(parseAlg(alg)).filter(
    (t) => t.base !== 'x' && t.base !== 'y' && t.base !== 'z',
  );
  return formatAlg(stripAuf(tokens));
}

/**
 * Checks whether the user's executed moves match their saved algorithm
 * (ignoring leading/trailing AUF and whole-cube rotations, collapsing quarter-turns
 * and physical slice pairs like `L' R R L'` -> `M2`).
 */
export function isEquivalentExecutedAlg(
  actualMoves: readonly string[],
  savedAlgMoves: string,
): boolean {
  const collapsedActual = collapseQuarterMoves(actualMoves);
  const normActual = normalizeForComparison(collapsedActual);
  const normSaved = normalizeForComparison(savedAlgMoves);
  if (normActual === normSaved) return true;

  // Compare exact physical outer-face equivalents too (handles rotations like x in Aa perm & M slices)
  const physActual = formatAlg(stripAuf(parseAlg(expandToPhysicalOuterMoves(actualMoves.join(' ')))));
  const physSaved = formatAlg(stripAuf(parseAlg(expandToPhysicalOuterMoves(savedAlgMoves))));
  if (physActual === physSaved && physActual.length > 0) return true;

  // Also check if actual has identical STM and exact same cube effect when stripping AUF
  const actualStm = countStm(normActual);
  const savedStm = countStm(normSaved);
  if (actualStm === savedStm && actualStm > 0) {
    const s1 = getNormalizedFacelets(applyAlg(SOLVED_FACELETS, normActual));
    const s2 = getNormalizedFacelets(applyAlg(SOLVED_FACELETS, normSaved));
    if (s1 === s2) return true;
  }
  return false;
}

/**
 * Core Habit-Breaker verdict rule:
 * - Exact match to saved alg -> `matched` (no SRS push; marks `slowExecution` if > 1.4x baseline)
 * - Better/shorter/faster or merged-phase improvisation -> `better_than_saved` (no SRS push!)
 * - Deviated from saved alg AND (more moves > threshold OR slower > timePctThreshold) -> `habit_drift` (auto-queued to SRS!)
 */
export function evaluateHabitVerdict(input: HabitVerdictInput): HabitVerdictResult {
  const stmThreshold = input.stmThreshold ?? 1;
  const timePctThreshold = input.timePctThreshold ?? 15;
  const ignoreSlowTime = input.ignoreSlowTime ?? false;

  const collapsedActual = collapseQuarterMoves(input.actualMoves);
  const actualStm = countStm(stripAuf(parseAlg(collapsedActual)));
  const stmDelta = actualStm - input.savedAlgStm;
  const timeDeltaMs = Math.round(input.actualTimeMs - input.baselineExecMs);

  if (isEquivalentExecutedAlg(input.actualMoves, input.savedAlgMoves)) {
    return {
      verdict: 'matched',
      actualStm,
      stmDelta,
      timeDeltaMs,
      slowExecution: !ignoreSlowTime && input.actualTimeMs > input.baselineExecMs * 1.4,
      queuedForSrs: false,
    };
  }

  // Reward smarter improvisations (multislot / X-Cross / shorter / faster) without forcing SRS
  if (
    input.phaseMerged ||
    stmDelta < 0 ||
    (stmDelta <= stmThreshold && (ignoreSlowTime || input.actualTimeMs <= input.baselineExecMs * 0.95))
  ) {
    return {
      verdict: 'better_than_saved',
      actualStm,
      stmDelta,
      timeDeltaMs,
      slowExecution: false,
      queuedForSrs: false,
    };
  }

  const timeLimitMs = input.baselineExecMs * (1 + timePctThreshold / 100);
  if (stmDelta > stmThreshold || (!ignoreSlowTime && input.actualTimeMs > timeLimitMs)) {
    return {
      verdict: 'habit_drift',
      actualStm,
      stmDelta,
      timeDeltaMs,
      slowExecution: !ignoreSlowTime && input.actualTimeMs > timeLimitMs,
      queuedForSrs: true,
    };
  }

  return {
    verdict: 'better_than_saved',
    actualStm,
    stmDelta,
    timeDeltaMs,
    slowExecution: false,
    queuedForSrs: false,
  };
}

/**
 * Persists habit_drift findings from a Playground solve directly into Dexie SRS cards
 * so those exact directional cases immediately surface in the Training Habit Queue.
 */
export async function applyHabitFindingsToSrs(
  db: TrainerDb,
  findings: readonly HabitFindingRecord[],
  nowMs = Date.now(),
): Promise<number> {
  const flagged = findings.filter((f) => f.queuedForSrs);
  if (flagged.length === 0) return 0;

  await db.transaction('rw', db.srsCards, db.reviewLogs, async () => {
    for (const f of flagged) {
      const existing = await db.srsCards.get(f.directionalId);
      const next: SrsCardRecord = existing
        ? {
            ...existing,
            habitFlagged: true,
            habitDriftCount: existing.habitDriftCount + 1,
            dueAt: Math.min(existing.dueAt, nowMs),
            updatedAt: nowMs,
          }
        : {
            directionalId: f.directionalId,
            caseId: f.caseId,
            direction: f.direction,
            stage: 'learn',
            stageStreak: 0,
            fsrsCard: null,
            dueAt: nowMs,
            habitFlagged: true,
            habitDriftCount: 1,
            medianRecogMs: null,
            medianExecMs: f.actualTimeMs,
            reps: 0,
            updatedAt: nowMs,
          };

      await db.srsCards.put(next);
      await db.reviewLogs.add({
        directionalId: f.directionalId,
        timestamp: nowMs,
        rating: 1,
        recogMs: 0,
        execMs: f.actualTimeMs,
        source: 'playground-habit',
      });
    }
  });

  return flagged.length;
}
