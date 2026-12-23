import { type DirectionId } from '../cube-engine';
import { type CaseLookupIndex } from '../alg-catalog';
import {
  type CrossColorMode,
  type HabitFindingRecord,
  type PhaseBreakdownRecord,
  type TimedGyroFrame,
  type TimedMove,
} from '../storage-backup';

export interface SavedAlgTarget {
  directionalId: string;
  caseId: string;
  direction: DirectionId;
  moves: string;
  stm: number;
  baselineExecMs: number;
}

export interface PhaseSplitInput {
  scramble: string;
  moves: readonly TimedMove[];
  crossColorMode: CrossColorMode;
  lookupIndex: CaseLookupIndex;
  gyroFrames?: readonly TimedGyroFrame[];
}

export interface ExtendedPhaseBreakdown extends PhaseBreakdownRecord {
  phaseMerged: boolean;
}

export interface PhaseSplitResult {
  crossOrientation: string;
  phases: ExtendedPhaseBreakdown[];
  totalStm: number;
  totalDurationMs: number;
  fluencyPct: number;
}

export interface HabitVerdictInput {
  actualMoves: readonly string[];
  actualTimeMs: number;
  savedAlgMoves: string;
  savedAlgStm: number;
  baselineExecMs: number;
  phaseMerged: boolean;
  stmThreshold?: number;
  timePctThreshold?: number;
  /** When true (used for F2L phases), slow recognition/execution alone never flags habit drift or slow execution. */
  ignoreSlowTime?: boolean;
}

export interface HabitVerdictResult {
  verdict: 'matched' | 'better_than_saved' | 'habit_drift';
  actualStm: number;
  stmDelta: number;
  timeDeltaMs: number;
  slowExecution: boolean;
  queuedForSrs: boolean;
}

export interface AnalyzeSolveInput extends PhaseSplitInput {
  savedTargets: ReadonlyMap<string, SavedAlgTarget>;
  stmThreshold?: number;
  timePctThreshold?: number;
  targetTps?: number;
}

export interface AnalyzeSolveResult extends PhaseSplitResult {
  habitFindings: HabitFindingRecord[];
}
