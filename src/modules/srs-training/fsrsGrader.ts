import {
  Rating,
  createEmptyCard,
  fsrs,
  type Card,
  type Grade,
  type State,
} from 'ts-fsrs';
import { type DirectionId } from '../cube-engine';
import {
  makeDirectionalId,
  type SerializedFsrsCard,
  type SrsCardRecord,
} from '../storage-backup';
import { type AutoRatingInput, type FsrsRatingNumber } from './types';

const scheduler = fsrs();

export function createInitialSrsCard(
  caseId: string,
  direction: DirectionId,
  nowMs = Date.now(),
): SrsCardRecord {
  return {
    directionalId: makeDirectionalId(caseId, direction),
    caseId,
    direction,
    stage: 'learn',
    stageStreak: 0,
    fsrsCard: null,
    dueAt: nowMs,
    habitFlagged: false,
    habitDriftCount: 0,
    medianRecogMs: null,
    medianExecMs: null,
    reps: 0,
    updatedAt: nowMs,
  };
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

/**
 * Automatic FSRS grading from real GAN i4 recognition + execution metrics.
 */
export function computeAutoRating(input: AutoRatingInput): FsrsRatingNumber {
  if (
    !input.solvedCorrectly ||
    input.usedHint ||
    input.wrongTurns >= 2 ||
    (input.strictAlgMode && !input.matchedSavedAlg)
  ) {
    return 1; // Again
  }

  const target = Math.max(300, input.targetExecMs);
  if (
    input.wrongTurns === 1 ||
    input.recognitionMs > 1800 ||
    input.executionMs > target * 1.35
  ) {
    return 2; // Hard
  }

  if (
    input.wrongTurns === 0 &&
    input.recognitionMs <= 900 &&
    input.executionMs <= target * 0.95
  ) {
    return 4; // Easy
  }

  return 3; // Good
}

function updateRollingMetric(prev: number | null, sample: number): number {
  if (sample <= 0) return prev ?? 0;
  if (prev === null || prev <= 0) return Math.round(sample);
  // Exponentially weighted moving median approximation (70% history, 30% fresh rep)
  return Math.round(prev * 0.7 + sample * 0.3);
}

export interface ApplyRepInput {
  rating: FsrsRatingNumber;
  recogMs: number;
  execMs: number;
  nowMs?: number;
}

export interface ApplyRepOutput {
  card: SrsCardRecord;
  promotedTo: SrsCardRecord['stage'] | null;
  clearedHabitFlag: boolean;
  nextIntervalMs: number;
}

/**
 * Advances a 4-direction SRS card across the 3-stage mastery pipeline
 * (`learn` -> `fade` -> `review`) and schedules reviews with `ts-fsrs`.
 */
export function applyRepToSrsCard(
  prev: SrsCardRecord,
  input: ApplyRepInput,
): ApplyRepOutput {
  const nowMs = input.nowMs ?? Date.now();
  const now = new Date(nowMs);
  const isClean = input.rating >= 3;

  let nextStage = prev.stage;
  let nextStreak = isClean ? prev.stageStreak + 1 : 0;
  let promotedTo: SrsCardRecord['stage'] | null = null;
  let fsrsSerialized = prev.fsrsCard;
  let dueAt = nowMs;
  let habitFlagged = prev.habitFlagged;
  let clearedHabitFlag = false;

  if (prev.stage === 'new' || prev.stage === 'learn') {
    if (nextStreak >= 2) {
      nextStage = 'fade';
      nextStreak = 0;
      promotedTo = 'fade';
    } else {
      nextStage = 'learn';
    }
    dueAt = nowMs;
  } else if (prev.stage === 'fade') {
    if (nextStreak >= 2) {
      nextStage = 'review';
      nextStreak = 0;
      promotedTo = 'review';
      // Graduate into FSRS scheduling immediately!
      const prevCardObj = deserializeCard(prev.fsrsCard, now);
      const safeNow =
        prevCardObj.last_review && now.getTime() < prevCardObj.last_review.getTime()
          ? new Date(prevCardObj.last_review.getTime())
          : now;
      const scheduled = scheduler.next(prevCardObj, safeNow, toFsrsGrade(input.rating));
      fsrsSerialized = serializeCard(scheduled.card);
      dueAt = scheduled.card.due.getTime();
    } else {
      dueAt = nowMs;
    }
  } else {
    // Stage === 'review': full FSRS scheduling
    const prevCardObj = deserializeCard(prev.fsrsCard, now);
    const safeNow =
      prevCardObj.last_review && now.getTime() < prevCardObj.last_review.getTime()
        ? new Date(prevCardObj.last_review.getTime())
        : now;
    const scheduled = scheduler.next(prevCardObj, safeNow, toFsrsGrade(input.rating));
    fsrsSerialized = serializeCard(scheduled.card);
    dueAt = scheduled.card.due.getTime();

    // Clear Playground habit flag after 2 clean Blind Drill reps in Review stage
    if (habitFlagged && nextStreak >= 2) {
      habitFlagged = false;
      clearedHabitFlag = true;
    }
  }

  const nextCard: SrsCardRecord = {
    ...prev,
    stage: nextStage,
    stageStreak: nextStreak,
    fsrsCard: fsrsSerialized,
    dueAt,
    habitFlagged,
    medianRecogMs: updateRollingMetric(prev.medianRecogMs, input.recogMs),
    medianExecMs: updateRollingMetric(prev.medianExecMs, input.execMs),
    reps: prev.reps + 1,
    updatedAt: nowMs,
  };

  return {
    card: nextCard,
    promotedTo,
    clearedHabitFlag,
    nextIntervalMs: Math.max(0, dueAt - nowMs),
  };
}

export function formatIntervalLabel(intervalMs: number): string {
  if (intervalMs <= 60_000) return 'Luyện tiếp ngay';
  const mins = Math.round(intervalMs / 60_000);
  if (mins < 60) return `${mins} phút`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} giờ`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} ngày`;
  const months = Math.round(days / 30);
  return `${months} tháng`;
}

export const RATING_LABELS: Record<FsrsRatingNumber, string> = {
  1: 'Ôn lại (Again)',
  2: 'Khó (Hard)',
  3: 'Tốt (Good)',
  4: 'Dễ (Easy)',
};
