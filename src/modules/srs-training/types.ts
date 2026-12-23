import { type DirectionId, type ScrambleTrackerState } from '../cube-engine';
import { type CfopSubset, type DirectionalAlgCase } from '../alg-catalog';
import {
  type SrsCardRecord,
  type SrsStage,
  type TrainingQueueMode,
} from '../storage-backup';

export type FsrsRatingNumber = 1 | 2 | 3 | 4; // 1=Again, 2=Hard, 3=Good, 4=Easy

export type DeckSource = 'habit' | 'due' | 'starred' | 'subset';
export type TrainingMode = 'auto' | 'learn' | 'drill';
export type { TrainingQueueMode };

export interface DeckFilter {
  source: DeckSource;
  subsets?: readonly CfopSubset[];
  directions?: readonly DirectionId[];
  limit?: number;
}

export interface TrainingDeckItem {
  directionalId: string;
  caseId: string;
  direction: DirectionId;
  directionalCase: DirectionalAlgCase;
  selectedMoves: string;
  selectedTriggers: string;
  selectedStm: number;
  starred: boolean;
  habitFlagged: boolean;
  habitDriftCount: number;
  stage: SrsStage;
  dueAt: number;
  medianExecMs: number | null;
  srsCard: SrsCardRecord | null;
}

export interface AutoRatingInput {
  solvedCorrectly: boolean;
  matchedSavedAlg: boolean;
  strictAlgMode: boolean;
  usedHint: boolean;
  wrongTurns: number;
  recognitionMs: number;
  executionMs: number;
  targetExecMs: number;
}

export interface SetupSnapshot {
  totalMoves: number;
  completedCount: number;
  remainingSetupMoves: string[];
  recoveryMoves: string[];
  expectedNextMove: string | null;
  completed: boolean;
  targetFacelets: string;
  tracker: ScrambleTrackerState;
}

export type RepPhase = 'setup' | 'ready' | 'executing' | 'result';

export interface RepResult {
  recognitionMs: number;
  executionMs: number;
  totalMs: number;
  actualMoves: string[];
  actualStm: number;
  matchedSavedAlg: boolean;
  usedHint: boolean;
  wrongTurns: number;
  autoRating: FsrsRatingNumber;
}

export interface RepControllerState {
  phase: RepPhase;
  stage: SrsStage;
  setup: SetupSnapshot;
  /** The exact pure outer-face setup scramble chosen for this rep (including any randomAuf). */
  activeSetupScramble: string;
  /** 0-based index within directionalCase.scrambles. */
  scrambleIndex: number;
  /** Total number of distinct non-spoiling scrambles available for this case direction. */
  scramblePoolSize: number;
  randomAuf: string;
  executedMoves: string[];
  usedHint: boolean;
  wrongTurns: number;
  setupCompletedAtMs: number | null;
  firstExecMoveAtMs: number | null;
  result: RepResult | null;
}
