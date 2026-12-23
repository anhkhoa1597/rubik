import { Rating, createEmptyCard, fsrs, type Card, type Grade, type State } from 'ts-fsrs';
import { type DirectionId } from '../cube-engine';
import { type CaseLookupIndex } from '../alg-catalog';
import {
  makeDirectionalId,
  type CaseSolveHistoryStats,
  type HabitFindingRecord,
  type PhaseBreakdownRecord,
  type SerializedFsrsCard,
  type SolveDetailRecord,
  type SrsCardRecord,
  type TrainerDb,
} from '../storage-backup';
import { type FsrsRatingNumber } from './types';

const scheduler = fsrs();
const SYNCED_SOLVES_SETTINGS_KEY = 'srs-synced-solve-ids-v1';
const DAY_MS = 86_400_000;

export type SrsWeaknessReason =
  | 'habit_drift'
  | 'inefficient_stm'
  | 'slow_recognition'
  | 'slow_execution'
  | 'regressing'
  | 'fsrs_due';

export interface SrsReasonTag {
  reason: SrsWeaknessReason;
  label: string;
  detail: string;
  severity: 'high' | 'medium' | 'low';
  points: number;
}

export interface PersonalBenchmarks {
  f2lRecogMs: number;
  ollRecogMs: number;
  pllRecogMs: number;
  f2lTps: number;
  ollTps: number;
  pllTps: number;
}

export interface SmartSrsEvaluation {
  directionalId: string;
  caseId: string;
  direction: DirectionId;
  card: SrsCardRecord;
  /** 0..100 urgency score (higher = should review sooner). */
  urgencyScore: number;
  /** Whether this case currently needs smart SRS review. */
  needsReview: boolean;
  /** Estimated FSRS recall probability (0..100%). */
  retrievabilityPct: number;
  primaryReason: SrsWeaknessReason | null;
  reasons: SrsReasonTag[];
  /** Estimated time saved per encounter (ms) by bringing this case to the player's own baseline. */
  estimatedTimeSavedMs: number;
  /** Recommended Training mode for this case: Learn (wrong alg/2-look) vs Blind Drill (speed/recog/FSRS). */
  recommendedMode: 'learn' | 'drill';
}

export interface SmartSrsReport {
  benchmarks: PersonalBenchmarks;
  trackedCasesCount: number;
  totalSolveEncounters: number;
  recommendations: SmartSrsEvaluation[];
  masteredCount: number;
  byDirectionalId: Map<string, SmartSrsEvaluation>;
  top5EstimatedSaveMs: number;
}

type StageBucket = 'F2L' | 'OLL' | 'PLL';

function inferStageBucket(caseId: string): StageBucket {
  if (caseId.startsWith('F2L') || caseId.startsWith('AF2L')) return 'F2L';
  if (caseId.startsWith('OLLCP')) return 'PLL';
  if (caseId.startsWith('OLL') || caseId.startsWith('WV')) return 'OLL';
  return 'PLL';
}

function medianOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function serializeCard(card: Card): SerializedFsrsCard {
  return {
    due: card.due.toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review: card.last_review ? card.last_review.toISOString() : undefined,
  };
}

function deserializeCard(raw: SerializedFsrsCard | null, now: Date): Card {
  if (!raw) return createEmptyCard(now);
  return {
    due: new Date(raw.due),
    stability: raw.stability,
    difficulty: raw.difficulty,
    scheduled_days: raw.scheduled_days,
    learning_steps: raw.learning_steps,
    reps: raw.reps,
    lapses: raw.lapses,
    state: raw.state as State,
    last_review: raw.last_review ? new Date(raw.last_review) : undefined,
  };
}

function toFsrsGrade(rating: FsrsRatingNumber): Grade {
  switch (rating) {
    case 1:
      return Rating.Again;
    case 2:
      return Rating.Hard;
    case 3:
      return Rating.Good;
    case 4:
      return Rating.Easy;
  }
}

function safeFsrsNext(
  raw: SerializedFsrsCard | null,
  atMs: number,
  grade: Grade,
): Card {
  const targetDate = new Date(atMs);
  const card = deserializeCard(raw, targetDate);
  // ts-fsrs throws FSRSValidationError("Invalid delta_t") whenever `now < card.last_review`
  // (e.g. replaying older historical solves during rescan, or timezone/clock skew).
  const safeDate =
    card.last_review && targetDate.getTime() < card.last_review.getTime()
      ? new Date(card.last_review.getTime())
      : targetDate;
  return scheduler.next(card, safeDate, grade).card;
}

function ema(prev: number, sample: number, alpha = 0.35): number {
  if (!Number.isFinite(prev) || prev <= 0) return sample;
  if (!Number.isFinite(sample) || sample <= 0) return prev;
  return prev * (1 - alpha) + sample * alpha;
}

/**
 * Computes adaptive per-stage baselines (F2L / OLL / PLL) from the player's own real-solve history
 * so weakness detection scales accurately for sub-20, sub-15, sub-10, and sub-7 cubers alike.
 */
export function computePersonalBenchmarks(
  cards: readonly SrsCardRecord[],
  targetTps = 4.5,
): PersonalBenchmarks {
  const safeTps = Math.max(2.0, Math.min(12.0, targetTps || 4.5));
  const recogByBucket: Record<StageBucket, number[]> = { F2L: [], OLL: [], PLL: [] };
  const tpsByBucket: Record<StageBucket, number[]> = { F2L: [], OLL: [], PLL: [] };

  for (const c of cards) {
    const ps = c.playgroundStats;
    if (!ps || ps.encounters <= 0) continue;
    const bucket = inferStageBucket(c.caseId);
    if (ps.avgRecogMs > 0) recogByBucket[bucket].push(ps.avgRecogMs);
    if (ps.avgTps > 0) tpsByBucket[bucket].push(ps.avgTps);
  }

  const pickRecog = (arr: number[], fallback: number) => {
    const med = arr.length >= 3 ? medianOf(arr) : null;
    return Math.round(Math.max(260, Math.min(2200, med ?? fallback)));
  };

  const pickTps = (arr: number[], fallback: number) => {
    const med = arr.length >= 3 ? medianOf(arr) : null;
    return Number(Math.max(2.0, Math.min(11.0, med ?? fallback)).toFixed(2));
  };

  return {
    f2lRecogMs: pickRecog(recogByBucket.F2L, 650),
    ollRecogMs: pickRecog(recogByBucket.OLL, 750),
    pllRecogMs: pickRecog(recogByBucket.PLL, 850),
    f2lTps: pickTps(tpsByBucket.F2L, safeTps * 0.92),
    ollTps: pickTps(tpsByBucket.OLL, safeTps),
    pllTps: pickTps(tpsByBucket.PLL, safeTps * 1.05),
  };
}

function getBucketBenchmarks(
  caseId: string,
  benchmarks: PersonalBenchmarks,
): { recogMs: number; tps: number } {
  const b = inferStageBucket(caseId);
  if (b === 'F2L') return { recogMs: benchmarks.f2lRecogMs, tps: benchmarks.f2lTps };
  if (b === 'OLL') return { recogMs: benchmarks.ollRecogMs, tps: benchmarks.ollTps };
  return { recogMs: benchmarks.pllRecogMs, tps: benchmarks.pllTps };
}

export interface PhaseEncounterEvaluation {
  rating: FsrsRatingNumber;
  isBlunder: boolean;
  isFumble: boolean;
  isClean: boolean;
  isHabitDrift: boolean;
}

/**
 * Evaluates a single recognized CFOP phase from a real Playground smart-cube solve
 * into an FSRS rating (`1=Again, 2=Hard, 3=Good, 4=Easy`).
 *
 * Never punishes `better_than_saved` improvisations or merged multi-slot phases!
 */
export function evaluatePlaygroundPhaseEncounter(input: {
  caseId: string;
  phase: PhaseBreakdownRecord;
  expectedStm: number;
  habitFinding?: HabitFindingRecord;
  benchmarks: PersonalBenchmarks;
}): PhaseEncounterEvaluation {
  const { caseId, phase, expectedStm, habitFinding, benchmarks } = input;
  const { recogMs: benchRecog, tps: benchTps } = getBucketBenchmarks(caseId, benchmarks);

  // Reward smarter improvisations (multislot / X-Cross / shorter+faster than saved alg)
  if (habitFinding?.verdict === 'better_than_saved' || phase.phaseMerged) {
    return {
      rating: 4,
      isBlunder: false,
      isFumble: false,
      isClean: true,
      isHabitDrift: false,
    };
  }

  const isF2l = inferStageBucket(caseId) === 'F2L';
  const stmDelta = phase.stm - Math.max(1, expectedStm);
  const fluency = phase.fluencyPct ?? 75;
  const isHabitDrift = habitFinding?.verdict === 'habit_drift';

  // Rating 1 (Again): Habit drift, 2-look / major excess moves (+4 STM), or severe blunder
  if (isHabitDrift || stmDelta >= 4 || phase.qualityTag === 'blunder') {
    return {
      rating: 1,
      isBlunder: true,
      isFumble: false,
      isClean: false,
      isHabitDrift,
    };
  }

  // Rating 2 (Hard):
  // - F2L / AF2L: ONLY penalize suboptimal / excess-move solutions (+2..3 STM), never slow lookahead/recognition!
  // - OLL / PLL / ZBLL: also catch slow recognition, low TPS, choppy execution, or fumble pauses.
  const slowRecog = !isF2l && phase.recognitionMs > Math.max(900, benchRecog * 1.45);
  const slowTps = !isF2l && phase.tps > 0 && phase.tps < Math.max(2.1, benchTps * 0.72);
  const choppy = !isF2l && fluency < 58;
  const slowHabit = !isF2l && Boolean(habitFinding?.slowExecution);
  const isFumbleTag = !isF2l && phase.qualityTag === 'fumble';

  if (stmDelta >= 2 || slowRecog || slowTps || choppy || slowHabit || isFumbleTag) {
    return {
      rating: 2,
      isBlunder: false,
      isFumble: true,
      isClean: false,
      isHabitDrift: false,
    };
  }

  // Rating 4 (Easy): Optimal/short STM, crisp execution (F2L ignores recognition pause length)
  const snappyRecog = isF2l || phase.recognitionMs <= Math.min(700, benchRecog * 0.95);
  const crispSpeed = isF2l ? fluency >= 76 : phase.tps >= benchTps * 0.95 && fluency >= 76;
  if (stmDelta <= 0 && snappyRecog && crispSpeed) {
    return {
      rating: 4,
      isBlunder: false,
      isFumble: false,
      isClean: true,
      isHabitDrift: false,
    };
  }

  return {
    rating: 3,
    isBlunder: false,
    isFumble: false,
    isClean: true,
    isHabitDrift: false,
  };
}

export interface ApplyPlaygroundPhaseInput {
  solveId: string;
  caseId: string;
  direction: DirectionId;
  phase: PhaseBreakdownRecord;
  expectedStm: number;
  habitFinding?: HabitFindingRecord;
  benchmarks: PersonalBenchmarks;
  timestampMs: number;
}

/**
 * Pure update: merges a real Playground solve phase encounter into an `SrsCardRecord`:
 * - Always records aggregated `playgroundStats` (encounters, avg recog/exec/STM/TPS/fluency, recentRatings).
 * - Automatically schedules FSRS review intervals when weaknesses occur, OR pushes due dates out
 *   naturally when the player nails the case cleanly during real solves!
 */
export function applyPlaygroundPhaseToSrsCard(
  prev: SrsCardRecord | null,
  input: ApplyPlaygroundPhaseInput,
): { card: SrsCardRecord; evaluation: PhaseEncounterEvaluation } {
  const { solveId, caseId, direction, phase, expectedStm, habitFinding, benchmarks, timestampMs } =
    input;
  const directionalId = makeDirectionalId(caseId, direction);
  const evaluation = evaluatePlaygroundPhaseEncounter({
    caseId,
    phase,
    expectedStm,
    habitFinding,
    benchmarks,
  });

  const prevStats = prev?.playgroundStats;
  const fluency = phase.fluencyPct ?? 75;
  const nextStats: CaseSolveHistoryStats = prevStats
    ? {
        encounters: prevStats.encounters + 1,
        cleanCount: prevStats.cleanCount + (evaluation.isClean ? 1 : 0),
        fumbleCount: prevStats.fumbleCount + (evaluation.isFumble ? 1 : 0),
        blunderCount: prevStats.blunderCount + (evaluation.isBlunder ? 1 : 0),
        avgRecogMs: Math.round(ema(prevStats.avgRecogMs, phase.recognitionMs)),
        avgExecMs: Math.round(ema(prevStats.avgExecMs, phase.executionMs)),
        avgStm: Number(ema(prevStats.avgStm, phase.stm).toFixed(1)),
        expectedStm: Math.max(1, expectedStm),
        avgTps: Number(ema(prevStats.avgTps, phase.tps).toFixed(2)),
        avgFluencyPct: Math.round(ema(prevStats.avgFluencyPct, fluency)),
        recentRatings: [...prevStats.recentRatings, evaluation.rating].slice(-6),
        lastSeenAt: Math.max(prevStats.lastSeenAt, timestampMs),
        lastSolveId: solveId,
      }
    : {
        encounters: 1,
        cleanCount: evaluation.isClean ? 1 : 0,
        fumbleCount: evaluation.isFumble ? 1 : 0,
        blunderCount: evaluation.isBlunder ? 1 : 0,
        avgRecogMs: Math.round(phase.recognitionMs),
        avgExecMs: Math.round(phase.executionMs),
        avgStm: Number(phase.stm.toFixed(1)),
        expectedStm: Math.max(1, expectedStm),
        avgTps: Number(phase.tps.toFixed(2)),
        avgFluencyPct: Math.round(fluency),
        recentRatings: [evaluation.rating],
        lastSeenAt: timestampMs,
        lastSolveId: solveId,
      };

  const prevStage = prev?.stage ?? (evaluation.rating === 1 ? 'learn' : 'review');
  let nextStage = prevStage;
  let nextStreak = prev?.stageStreak ?? 0;
  let fsrsSerialized = prev?.fsrsCard ?? null;
  let dueAt = prev?.dueAt ?? timestampMs;
  let habitFlagged = prev?.habitFlagged ?? false;
  let habitDriftCount = prev?.habitDriftCount ?? 0;
  let snoozedUntil = prev?.snoozedUntil;

  const lastFsrsReviewMs = prev?.fsrsCard?.last_review
    ? Date.parse(prev.fsrsCard.last_review)
    : null;
  const isOlderThanExistingFsrs =
    lastFsrsReviewMs !== null &&
    Number.isFinite(lastFsrsReviewMs) &&
    timestampMs < lastFsrsReviewMs;

  if (evaluation.isHabitDrift && habitFinding?.queuedForSrs) {
    habitFlagged = true;
    habitDriftCount += 1;
    snoozedUntil = undefined;
  }

  // If replaying a historical solve older than a newer Training/FSRS review, update
  // `playgroundStats` only without rewinding the newer FSRS schedule!
  if (!isOlderThanExistingFsrs) {
    if (evaluation.rating === 1) {
      // Urgent weakness: immediately due in SRS
      nextStreak = 0;
      snoozedUntil = undefined;
      if (fsrsSerialized) {
        fsrsSerialized = serializeCard(safeFsrsNext(fsrsSerialized, timestampMs, Rating.Again));
      }
      dueAt = Math.min(dueAt, timestampMs);
    } else if (evaluation.rating === 2) {
      // Moderate weakness: pull review closer (immediate if recurring fumble or new card)
      nextStreak = 0;
      const scheduledCard = safeFsrsNext(fsrsSerialized, timestampMs, Rating.Hard);
      fsrsSerialized = serializeCard(scheduledCard);
      if (!prev || nextStats.fumbleCount + nextStats.blunderCount >= 2 || prevStage !== 'review') {
        dueAt = Math.min(dueAt, timestampMs);
      } else {
        dueAt = Math.min(scheduledCard.due.getTime(), timestampMs + 12 * 3_600_000);
      }
    } else {
      // Clean real-solve execution (Good / Easy): acts as an implicit successful FSRS review!
      // Never spams "Cần ôn SRS" for cases the player already nails in solves.
      if (!prev) {
        nextStage = 'review';
        const scheduledCard = safeFsrsNext(null, timestampMs, toFsrsGrade(evaluation.rating));
        fsrsSerialized = serializeCard(scheduledCard);
        dueAt = scheduledCard.due.getTime();
      } else if (prev.stage === 'review' && !habitFlagged) {
        const scheduledCard = safeFsrsNext(
          prev.fsrsCard,
          timestampMs,
          toFsrsGrade(evaluation.rating),
        );
        fsrsSerialized = serializeCard(scheduledCard);
        dueAt = scheduledCard.due.getTime();
        nextStreak = prev.stageStreak + 1;
      } else if (!habitFlagged) {
        // Learning card nailed in real play: record progress without prematurely skipping Training stages
        nextStreak = prev.stageStreak + 1;
      }
    }
  }

  const nextCard: SrsCardRecord = {
    directionalId,
    caseId,
    direction,
    stage: nextStage,
    stageStreak: nextStreak,
    fsrsCard: fsrsSerialized,
    dueAt,
    habitFlagged,
    habitDriftCount,
    medianRecogMs:
      prev?.medianRecogMs != null
        ? Math.round(prev.medianRecogMs * 0.7 + phase.recognitionMs * 0.3)
        : Math.round(phase.recognitionMs),
    medianExecMs:
      prev?.medianExecMs != null
        ? Math.round(prev.medianExecMs * 0.7 + phase.executionMs * 0.3)
        : Math.round(phase.executionMs),
    reps: prev?.reps ?? 0,
    playgroundStats: nextStats,
    snoozedUntil,
    updatedAt: Math.max(prev?.updatedAt ?? 0, timestampMs),
  };

  return { card: nextCard, evaluation };
}

/**
 * Estimates FSRS recall probability (`0..100%`) for a card at `nowMs`.
 */
export function estimateCardRetrievabilityPct(card: SrsCardRecord, nowMs = Date.now()): number {
  if (card.fsrsCard) {
    const now = new Date(nowMs);
    const deserialized = deserializeCard(card.fsrsCard, now);
    if (deserialized.last_review && deserialized.stability > 0) {
      try {
        const safeNow =
          now.getTime() < deserialized.last_review.getTime()
            ? new Date(deserialized.last_review.getTime())
            : now;
        const raw = scheduler.retrievability(deserialized, safeNow);
        if (Number.isFinite(raw)) {
          return Math.max(5, Math.min(100, Math.round(raw * 100)));
        }
      } catch {
        // Fallback below if persisted card has invalid FSRS parameters
      }
    }
  }

  // Fallback estimate for cards without an active FSRS review state yet
  const ps = card.playgroundStats;
  if (ps && ps.encounters > 0) {
    const cleanRatio = ps.cleanCount / ps.encounters;
    const daysSince = Math.max(0, (nowMs - ps.lastSeenAt) / DAY_MS);
    const decay = Math.exp(-daysSince / 7);
    return Math.max(15, Math.min(98, Math.round((40 + cleanRatio * 55) * decay)));
  }

  return card.dueAt <= nowMs ? 55 : 88;
}

/**
 * Evaluates a single `SrsCardRecord` across 6 coaching signals:
 * 1. Habit drift (lệch công thức quán tính cũ)
 * 2. Excess STM / 2-look inefficiency (dư bước so với tối ưu)
 * 3. Slow recognition vs player's own median (khựng nhận diện)
 * 4. Slow execution / low fluency vs player's own TPS (thực thi chậm / vấp)
 * 5. Recent regression (sa sút trong các lần gặp gần nhất)
 * 6. FSRS forgetting curve overdue / low retrievability (đến hạn ôn FSRS)
 */
export function evaluateSmartSrsCard(
  card: SrsCardRecord,
  benchmarks: PersonalBenchmarks,
  nowMs = Date.now(),
): SmartSrsEvaluation {
  const reasons: SrsReasonTag[] = [];
  const ps = card.playgroundStats;
  const isF2l = inferStageBucket(card.caseId) === 'F2L';
  // For untrained F2L cards whose solves were optimal (no habit drift, no blunders, no excess STM),
  // ignore any stale pre-existing ratings or due flags that were only caused by slow lookahead pauses.
  const isOptimalUntrainedF2l =
    isF2l &&
    card.reps === 0 &&
    !card.habitFlagged &&
    Boolean(
      ps && ps.encounters > 0 && ps.blunderCount === 0 && ps.avgStm - Math.max(1, ps.expectedStm) < 1.8,
    );
  const { recogMs: benchRecog, tps: benchTps } = getBucketBenchmarks(card.caseId, benchmarks);
  const retrievabilityPct = estimateCardRetrievabilityPct(card, nowMs);

  let rawScore = 0;
  let estimatedTimeSavedMs = 0;

  // 1. Habit drift from Playground
  if (card.habitFlagged) {
    const pts = Math.min(55, 38 + Math.min(4, card.habitDriftCount) * 4);
    rawScore += pts;
    reasons.push({
      reason: 'habit_drift',
      label: card.habitDriftCount > 1 ? `Lệch quán tính ×${card.habitDriftCount}` : 'Lệch quán tính cũ',
      detail: 'Bạn xoay khác công thức tối ưu đã lưu và chậm/dư bước hơn trong giải thật',
      severity: 'high',
      points: pts,
    });
  }

  if (ps && ps.encounters > 0) {
    const stmOver = ps.avgStm - Math.max(1, ps.expectedStm);

    // 2. Excess STM / 2-look inefficiency
    if (stmOver >= 1.8) {
      const pts = Math.min(38, Math.round(18 + stmOver * 3.5));
      rawScore += pts;
      estimatedTimeSavedMs += Math.round((stmOver / Math.max(2.5, benchTps)) * 1000);
      reasons.push({
        reason: 'inefficient_stm',
        label: stmOver >= 4 ? `2-look / dư +${stmOver.toFixed(1)} bước` : `Dư +${stmOver.toFixed(1)} STM`,
        detail: `TB ${ps.avgStm.toFixed(1)} vs chuẩn ${ps.expectedStm} STM qua ${ps.encounters} lần gặp`,
        severity: stmOver >= 4 ? 'high' : 'medium',
        points: pts,
      });
    }

    // 3. Slow recognition vs player's own median (Last Layer only — never flag F2L/AF2L lookahead pauses)
    const recogThreshold = Math.max(850, benchRecog * 1.35);
    if (!isF2l && ps.avgRecogMs > recogThreshold) {
      const ratio = ps.avgRecogMs / Math.max(300, benchRecog);
      const pts = Math.min(30, Math.round(14 + (ratio - 1.2) * 18));
      rawScore += pts;
      estimatedTimeSavedMs += Math.max(0, ps.avgRecogMs - benchRecog);
      reasons.push({
        reason: 'slow_recognition',
        label: `Khựng nhận diện ${(ps.avgRecogMs / 1000).toFixed(2)}s`,
        detail: `Chậm hơn mức TB của bạn (${(benchRecog / 1000).toFixed(2)}s)`,
        severity: ratio >= 1.75 ? 'high' : 'medium',
        points: pts,
      });
    }

    // 4. Slow execution / low fluency (Last Layer only — F2L TPS is skewed by lookahead pauses)
    const lowFluency = ps.avgFluencyPct < 60;
    const lowTps = ps.avgTps > 0 && ps.avgTps < Math.max(2.1, benchTps * 0.75);
    if (!isF2l && (lowFluency || lowTps)) {
      const tpsGap = lowTps ? Math.max(0, benchTps - ps.avgTps) : 0;
      const fluencyGap = lowFluency ? Math.max(0, 65 - ps.avgFluencyPct) : 0;
      const pts = Math.min(26, Math.round(12 + tpsGap * 5 + fluencyGap * 0.35));
      rawScore += pts;
      if (lowTps && ps.avgExecMs > 0) {
        const idealExecMs = (Math.max(1, ps.expectedStm) / benchTps) * 1000;
        estimatedTimeSavedMs += Math.max(0, Math.round(ps.avgExecMs - idealExecMs));
      }
      reasons.push({
        reason: 'slow_execution',
        label: lowTps
          ? `Xoay chậm ${ps.avgTps.toFixed(1)} TPS`
          : `Mất nhịp (${ps.avgFluencyPct}% mượt)`,
        detail: `TB của bạn ${benchTps.toFixed(1)} TPS · độ mượt case này ${ps.avgFluencyPct}%`,
        severity: ps.avgFluencyPct < 48 || tpsGap >= 1.5 ? 'high' : 'medium',
        points: pts,
      });
    }

    // 5. Recent regression / instability
    if (!isOptimalUntrainedF2l && ps.recentRatings.length >= 2) {
      const last2 = ps.recentRatings.slice(-2);
      const bothWeak = last2.every((r) => r <= 2);
      const earlier = ps.recentRatings.slice(0, -2);
      const earlierAvg =
        earlier.length > 0 ? earlier.reduce((a, b) => a + b, 0) / earlier.length : null;
      const recentAvg = last2.reduce((a, b) => a + b, 0) / last2.length;
      const dropped = earlierAvg !== null && earlierAvg - recentAvg >= 0.9 && recentAvg <= 2.5;

      if (bothWeak || dropped) {
        const pts = dropped ? 20 : 15;
        rawScore += pts;
        reasons.push({
          reason: 'regressing',
          label: dropped ? 'Đang sa sút gần đây' : 'Chưa ổn định (2 lượt gần nhất)',
          detail: 'Cần củng cố lại trí nhớ cơ bắp ngay để không quên công thức',
          severity: 'medium',
          points: pts,
        });
      }
    }
  }

  // 6. FSRS schedule overdue or low recall probability
  const isOverdue = !isOptimalUntrainedF2l && card.dueAt <= nowMs;
  const lowRetention =
    !isOptimalUntrainedF2l && retrievabilityPct < 85 && (card.reps > 0 || (ps?.encounters ?? 0) > 0);
  if (isOverdue || lowRetention) {
    const overdueDays = Math.max(0, (nowMs - card.dueAt) / DAY_MS);
    const retentionDrop = Math.max(0, 90 - retrievabilityPct);
    const pts = Math.min(34, Math.round(16 + overdueDays * 2.5 + retentionDrop * 0.45));
    rawScore += pts;
    reasons.push({
      reason: 'fsrs_due',
      label:
        overdueDays >= 1
          ? `Quá hạn ${Math.round(overdueDays)} ngày · Nhớ ~${retrievabilityPct}%`
          : retrievabilityPct < 95
            ? `Đến hạn ôn FSRS · Nhớ ~${retrievabilityPct}%`
            : 'Cần củng cố ngay (FSRS)',
      detail: 'Đường cong trí nhớ FSRS báo cần nhắc lại đúng thời điểm vàng',
      severity: retrievabilityPct < 70 || overdueDays >= 3 ? 'high' : 'low',
      points: pts,
    });
  }

  // Frequency impact multiplier: cases encountered often in real solves save more real time!
  const encounters = ps?.encounters ?? 0;
  const freqMultiplier = encounters >= 6 ? 1.2 : encounters >= 3 ? 1.12 : 1.0;
  const urgencyScore = Math.max(0, Math.min(100, Math.round(rawScore * freqMultiplier)));

  // Sort reasons by highest points first
  reasons.sort((a, b) => b.points - a.points);
  const primaryReason = reasons[0]?.reason ?? null;

  const isSnoozed = typeof card.snoozedUntil === 'number' && card.snoozedUntil > nowMs;
  // If the player already trained & graduated this case AFTER the last Playground encounter
  // and FSRS says it is not yet due (high retention), don't re-flag old pre-training solve stats!
  const addressedByTraining =
    card.reps > 0 &&
    card.stage === 'review' &&
    !card.habitFlagged &&
    !isOverdue &&
    !lowRetention &&
    (!ps || card.updatedAt > ps.lastSeenAt);

  const hasRealWeakness = !addressedByTraining && reasons.some((r) => r.reason !== 'fsrs_due');
  const needsReview = !isSnoozed && (card.habitFlagged || hasRealWeakness || isOverdue || lowRetention);

  if (addressedByTraining) {
    reasons.length = 0;
  }

  const effectivePrimaryReason = addressedByTraining ? null : primaryReason;
  const effectiveUrgency = addressedByTraining ? 0 : urgencyScore;

  const recommendedMode: 'learn' | 'drill' =
    effectivePrimaryReason === 'habit_drift' || effectivePrimaryReason === 'inefficient_stm'
      ? 'learn'
      : 'drill';

  return {
    directionalId: card.directionalId,
    caseId: card.caseId,
    direction: card.direction,
    card,
    urgencyScore: effectiveUrgency,
    needsReview,
    retrievabilityPct,
    primaryReason: effectivePrimaryReason,
    reasons,
    estimatedTimeSavedMs: addressedByTraining ? 0 : Math.min(6000, Math.round(estimatedTimeSavedMs)),
    recommendedMode,
  };
}

/**
 * Generates a full ranked Smart SRS Report across all tracked cards.
 */
export function buildSmartSrsReport(
  cards: readonly SrsCardRecord[],
  options?: { targetTps?: number; nowMs?: number },
): SmartSrsReport {
  const nowMs = options?.nowMs ?? Date.now();
  const benchmarks = computePersonalBenchmarks(cards, options?.targetTps ?? 4.5);

  const byDirectionalId = new Map<string, SmartSrsEvaluation>();
  const recommendations: SmartSrsEvaluation[] = [];
  let totalSolveEncounters = 0;
  let masteredCount = 0;

  for (const card of cards) {
    totalSolveEncounters += card.playgroundStats?.encounters ?? 0;
    const ev = evaluateSmartSrsCard(card, benchmarks, nowMs);
    byDirectionalId.set(card.directionalId, ev);
    if (ev.needsReview) {
      recommendations.push(ev);
    } else {
      masteredCount += 1;
    }
  }

  recommendations.sort((a, b) => {
    if (b.urgencyScore !== a.urgencyScore) return b.urgencyScore - a.urgencyScore;
    const aEnc = a.card.playgroundStats?.encounters ?? 0;
    const bEnc = b.card.playgroundStats?.encounters ?? 0;
    if (bEnc !== aEnc) return bEnc - aEnc;
    return a.card.dueAt - b.card.dueAt;
  });

  const top5EstimatedSaveMs = recommendations
    .slice(0, 5)
    .reduce((sum, r) => sum + r.estimatedTimeSavedMs, 0);

  return {
    benchmarks,
    trackedCasesCount: cards.length,
    totalSolveEncounters,
    recommendations,
    masteredCount,
    byDirectionalId,
    top5EstimatedSaveMs,
  };
}

export interface IngestSolveIntoSrsInput {
  solveId: string;
  timestampMs: number;
  phases: readonly PhaseBreakdownRecord[];
  habitFindings: readonly HabitFindingRecord[];
  lookupIndex: CaseLookupIndex;
  targetTps: number;
}

/**
 * Evaluates EVERY recognized CFOP phase (F2L, OLL, PLL, ZBLL) from a newly completed
 * Playground smart-cube solve, updates `srsCards` with rolling real-solve metrics & FSRS
 * scheduling, and appends `reviewLogs` atomically.
 */
export async function ingestSolveIntoSrs(
  db: TrainerDb,
  input: IngestSolveIntoSrsInput,
): Promise<{ updatedCount: number; flaggedCount: number }> {
  const recognizedPhases = input.phases.filter(
    (p): p is PhaseBreakdownRecord & { caseId: string; direction: DirectionId; directionalId: string } =>
      Boolean(p.caseId && p.direction && p.directionalId),
  );
  if (recognizedPhases.length === 0) {
    return { updatedCount: 0, flaggedCount: 0 };
  }

  const findingByDir = new Map<string, HabitFindingRecord>();
  for (const f of input.habitFindings) {
    findingByDir.set(f.directionalId, f);
  }

  let updatedCount = 0;
  let flaggedCount = 0;

  await db.transaction('rw', db.srsCards, db.reviewLogs, db.settings, async () => {
    const existingCards = await db.srsCards.toArray();
    const cardMap = new Map(existingCards.map((c) => [c.directionalId, c]));
    const benchmarks = computePersonalBenchmarks(existingCards, input.targetTps);

    const logsToAdd: {
      directionalId: string;
      timestamp: number;
      rating: 1 | 2 | 3 | 4;
      recogMs: number;
      execMs: number;
      source: 'playground-habit' | 'playground-solve';
    }[] = [];

    for (const phase of recognizedPhases) {
      const resolved = input.lookupIndex.getByDirectionalId(phase.directionalId);
      const habitFinding = findingByDir.get(phase.directionalId);
      const expectedStm = habitFinding?.savedAlgStm ?? resolved?.variants[0]?.stm ?? Math.max(1, phase.stm);

      const prevCard = cardMap.get(phase.directionalId) ?? null;
      if (prevCard?.playgroundStats?.lastSolveId === input.solveId) {
        continue;
      }

      const { card: nextCard, evaluation } = applyPlaygroundPhaseToSrsCard(prevCard, {
        solveId: input.solveId,
        caseId: phase.caseId,
        direction: phase.direction,
        phase,
        expectedStm,
        habitFinding,
        benchmarks,
        timestampMs: input.timestampMs,
      });

      cardMap.set(nextCard.directionalId, nextCard);
      await db.srsCards.put(nextCard);
      updatedCount += 1;
      if (evaluation.rating <= 2 || evaluation.isHabitDrift) flaggedCount += 1;

      logsToAdd.push({
        directionalId: nextCard.directionalId,
        timestamp: input.timestampMs,
        rating: evaluation.rating,
        recogMs: phase.recognitionMs,
        execMs: phase.executionMs,
        source: evaluation.isHabitDrift ? 'playground-habit' : 'playground-solve',
      });
    }

    if (logsToAdd.length > 0) {
      await db.reviewLogs.bulkAdd(logsToAdd);
    }

    const syncedEntry = await db.settings.get(SYNCED_SOLVES_SETTINGS_KEY);
    const prevIds = Array.isArray(syncedEntry?.value) ? (syncedEntry.value as string[]) : [];
    if (!prevIds.includes(input.solveId)) {
      await db.settings.put({
        key: SYNCED_SOLVES_SETTINGS_KEY,
        value: [...prevIds.slice(-4999), input.solveId],
      });
    }
  });

  return { updatedCount, flaggedCount };
}

/**
 * Replays historical smart-cube solves stored in `db.solves` + `db.solveDetails` to populate
 * or rebuild per-case real-solve evaluations (`playgroundStats`) and Smart SRS scheduling.
 *
 * - Default mode (`forceRebuild: false`): strictly idempotent; only processes solves not yet synced.
 * - Rebuild mode (`forceRebuild: true`): cleanly resets `playgroundStats` and re-evaluates EVERY
 *   historical solve while preserving Training `reps`, `stage`, and `snoozedUntil`.
 */
export async function syncSolveHistoryToSrs(
  db: TrainerDb,
  lookupIndex: CaseLookupIndex,
  targetTps = 4.5,
  options?: { forceRebuild?: boolean },
): Promise<{ syncedSolves: number; totalAnalyzedSolves: number; updatedCases: number }> {
  const forceRebuild = options?.forceRebuild ?? false;

  const [sessions, solves, details, syncedSetting] = await Promise.all([
    db.sessions.toArray(),
    db.solves.toArray(),
    db.solveDetails.toArray(),
    db.settings.get(SYNCED_SOLVES_SETTINGS_KEY),
  ]);

  const incognitoSessionIds = new Set(sessions.filter((s) => s.incognito).map((s) => s.id));
  const detailsById = new Map<string, SolveDetailRecord>(details.map((d) => [d.solveId, d]));
  const alreadySynced = new Set<string>(
    !forceRebuild && Array.isArray(syncedSetting?.value)
      ? (syncedSetting.value as string[])
      : [],
  );

  // Chronological order (oldest -> newest) so EMA & recentRatings reflect real progression;
  // strictly exclude any solve from an Incognito (Ẩn danh) session.
  const eligibleSolves = solves
    .filter(
      (s) =>
        s.penalty !== 'dnf' &&
        !incognitoSessionIds.has(s.sessionId) &&
        detailsById.has(s.id),
    )
    .sort((a, b) => a.timestamp - b.timestamp);

  const toProcess = eligibleSolves.filter((s) => !alreadySynced.has(s.id));

  if (toProcess.length === 0 && !forceRebuild) {
    return {
      syncedSolves: 0,
      totalAnalyzedSolves: eligibleSolves.length,
      updatedCases: 0,
    };
  }

  let updatedCases = 0;

  await db.transaction('rw', db.srsCards, db.settings, async () => {
    const existingCards = await db.srsCards.toArray();
    const cardMap = new Map<string, SrsCardRecord>();

    for (const c of existingCards) {
      if (forceRebuild) {
        const cleaned: SrsCardRecord = { ...c };
        delete cleaned.playgroundStats;
        cardMap.set(c.directionalId, cleaned);
      } else {
        cardMap.set(c.directionalId, c);
      }
    }

    const touchedIds = new Set<string>();

    for (const solve of toProcess) {
      const detail = detailsById.get(solve.id);
      if (!detail || detail.phases.length === 0) continue;

      const findingByDir = new Map(detail.habitFindings.map((f) => [f.directionalId, f]));
      const benchmarks = computePersonalBenchmarks(Array.from(cardMap.values()), targetTps);

      for (const phase of detail.phases) {
        if (!phase.caseId || !phase.direction || !phase.directionalId) continue;
        const prevCard = cardMap.get(phase.directionalId) ?? null;
        if (!forceRebuild && prevCard?.playgroundStats?.lastSolveId === solve.id) continue;

        const resolved = lookupIndex.getByDirectionalId(phase.directionalId);
        const habitFinding = findingByDir.get(phase.directionalId);
        const expectedStm =
          habitFinding?.savedAlgStm ?? resolved?.variants[0]?.stm ?? Math.max(1, phase.stm);

        const { card: nextCard } = applyPlaygroundPhaseToSrsCard(prevCard, {
          solveId: solve.id,
          caseId: phase.caseId,
          direction: phase.direction,
          phase,
          expectedStm,
          habitFinding,
          benchmarks,
          timestampMs: solve.timestamp,
        });

        cardMap.set(nextCard.directionalId, nextCard);
        touchedIds.add(nextCard.directionalId);
      }
      alreadySynced.add(solve.id);
    }

    if (forceRebuild) {
      await db.srsCards.bulkPut(Array.from(cardMap.values()));
      updatedCases = cardMap.size;
    } else if (touchedIds.size > 0) {
      const toPut = Array.from(touchedIds)
        .map((id) => cardMap.get(id))
        .filter((c): c is SrsCardRecord => Boolean(c));
      await db.srsCards.bulkPut(toPut);
      updatedCases = toPut.length;
    }

    await db.settings.put({
      key: SYNCED_SOLVES_SETTINGS_KEY,
      value: Array.from(alreadySynced).slice(-5000),
    });
  });

  return {
    syncedSolves: toProcess.length,
    totalAnalyzedSolves: eligibleSolves.length,
    updatedCases,
  };
}
