import Dexie, { type EntityTable } from 'dexie';
import { type CfopScramblePreset, type DirectionId, type FaceChar } from '../cube-engine';
import { DEFAULT_GESTURE_CONFIG, type GestureConfig } from '../gesture-engine';

export type SolvePenalty = 'none' | '+2' | 'dnf';
export type CrossColorMode = 'white' | 'dual' | 'neutral';
export type U8AbortMode = 'cancel' | 'dnf';
export type SrsStage = 'new' | 'learn' | 'fade' | 'review';
export type SessionScrambleType = 'random' | 'hand' | 'custom';
export type PhaseQualityTag =
  | 'optimal'
  | 'brilliant'
  | 'smooth'
  | 'predicted'
  | 'fumble'
  | 'blunder'
  | 'neutral';
export type CubeMode = 'smart' | 'regular';
export type TrainingQueueMode = 'random' | 'loop' | 'drill';

export interface TrainingDeckRecord {
  id: string;
  name: string;
  /** Ordered list of directionalIds selected in this custom training session (e.g. "PLL-T-perm::0"). */
  directionalIds: string[];
  /** Scramble & case playback mode: random, loop (sequential), or drill (repeat each case N times). */
  queueMode: TrainingQueueMode;
  /** Number of reps per case when queueMode === 'drill' (clamped 1..50). */
  drillCount: number;
  /** Preferred Training stage mode when starting this session. */
  trainingMode?: 'auto' | 'learn' | 'drill';
  createdAt: number;
  updatedAt: number;
}

export interface ScrambleStreamCursor {
  /** Currently viewed scramble index (0-based; 0 = scramble #1). */
  cursorIndex: number;
  /** Highest scramble index reached so far (frontier). Solving any scramble advances to frontierIndex + 1. */
  frontierIndex: number;
  /** Recent scramble strings keyed by 0-based index for 0ms instant reload & synchronous `<` / `>` navigation. */
  cachedScrambles?: Record<number, string>;
}

export interface SessionRecord {
  id: string;
  name: string;
  createdAt: number;
  inspectionEnabled: boolean;
  /** When true (Incognito / Ẩn danh), solves in this session are ephemeral and NEVER recorded in History, Insights, Smart SRS, Habit Drift, or Backup. */
  incognito?: boolean;
  scrambleType?: SessionScrambleType;
  /** CFOP Playground scramble preset (defaults to 'wca'). */
  scramblePreset?: CfopScramblePreset;
  customScrambles?: string[];
  /** Fixed deterministic RNG seed for this session's Playground scramble stream. */
  scrambleSeed?: number;
  /** Persistent cursor + frontier state per scramble stream key (e.g. 'wca', 'pll', 'custom'). */
  scrambleCursors?: Partial<Record<string, ScrambleStreamCursor>>;
}

export interface SolveRecord {
  id: string;
  sessionId: string;
  timestamp: number;
  timeMs: number;
  penalty: SolvePenalty;
  scramble: string;
  isSmartCube: boolean;
  stm: number | null;
  tps: number | null;
  fluencyPct?: number | null;
  deviceName?: string | null;
  crossMs?: number | null;
  f2lMs?: number | null;
  ollMs?: number | null;
  pllMs?: number | null;
  habitDriftCount: number;
}

export interface TimedMove {
  move: string;
  timestampMs: number;
}

export interface TimedGyroFrame {
  /** Milliseconds elapsed since solve start. */
  tMs: number;
  /** Screen-frame normalized quaternion [qx, qy, qz, qw] sampled from GAN i4 IMU. */
  q: [number, number, number, number];
}

export interface PhaseBreakdownRecord {
  phase: 'Cross' | 'F2L-1' | 'F2L-2' | 'F2L-3' | 'F2L-4' | 'OLL' | 'PLL' | 'ZBLL';
  startMoveIdx: number;
  endMoveIdx: number;
  recognitionMs: number;
  executionMs: number;
  durationMs: number;
  stm: number;
  tps: number;
  fluencyPct?: number;
  qualityTag?: PhaseQualityTag;
  slotColors?: [string, string];
  moves: string[];
  caseId?: string;
  direction?: DirectionId;
  directionalId?: string;
  phaseMerged?: boolean;
}

export interface HabitFindingRecord {
  directionalId: string;
  caseId: string;
  direction: DirectionId;
  phase: PhaseBreakdownRecord['phase'];
  verdict: 'matched' | 'better_than_saved' | 'habit_drift';
  actualMoves: string[];
  actualStm: number;
  actualTimeMs: number;
  savedAlgMoves: string;
  savedAlgStm: number;
  baselineExecMs: number;
  stmDelta: number;
  timeDeltaMs: number;
  slowExecution?: boolean;
  queuedForSrs: boolean;
}

export interface SolveDetailRecord {
  solveId: string;
  moves: TimedMove[];
  phases: PhaseBreakdownRecord[];
  habitFindings: HabitFindingRecord[];
  /** Optional GAN i4 gyro orientation stream recorded during the solve for 3D Replay Gyro. */
  gyroFrames?: TimedGyroFrame[];
}

export interface CustomAlgVariantRecord {
  id: string;
  moves: string;
  triggers: string;
  stm: number;
  qtm: number;
  tags?: string[];
}

export interface AlgPreferenceRecord {
  directionalId: string; // e.g. "F2L-27::BL" or "OLL-33::180"
  caseId: string;
  direction: DirectionId;
  starred: boolean;
  selectedVariantId: string | null;
  customVariants: CustomAlgVariantRecord[];
  personalNote?: string;
  updatedAt: number;
}

export interface CustomCaseRecord {
  id: string;
  subset: 'CUSTOM';
  group: string;
  name: string;
  mode: 'slot' | 'angle';
  baseAlg: string;
  /** Optional precomputed non-spoiling setup scrambles for the base direction (FR or 0°). */
  scrambles?: string[];
  createdAt: number;
  updatedAt: number;
}

export interface SerializedFsrsCard {
  due: string;
  stability: number;
  difficulty: number;
  elapsed_days?: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review?: string;
}

export interface CaseSolveHistoryStats {
  /** Number of real Playground smart solves where this directional case was encountered. */
  encounters: number;
  /** Clean / optimal executions (rating >= 3) in real solves. */
  cleanCount: number;
  /** Fumbles / slow recognition / low fluency encounters in real solves. */
  fumbleCount: number;
  /** Blunders / 2-look / high excess STM / habit-drift encounters in real solves. */
  blunderCount: number;
  /** Exponentially weighted average recognition time in real solves (ms). */
  avgRecogMs: number;
  /** Exponentially weighted average execution time in real solves (ms). */
  avgExecMs: number;
  /** Exponentially weighted average STM used in real solves. */
  avgStm: number;
  /** Expected optimal/saved STM for this directional case. */
  expectedStm: number;
  /** Exponentially weighted average TPS in real solves. */
  avgTps: number;
  /** Exponentially weighted average fluency % (10..100). */
  avgFluencyPct: number;
  /** Chronological recent real-solve ratings (up to 6, oldest -> newest) for trend detection. */
  recentRatings: (1 | 2 | 3 | 4)[];
  /** Timestamp of latest Playground encounter. */
  lastSeenAt: number;
  /** Latest solveId recorded for idempotent syncing. */
  lastSolveId?: string;
}

export interface SrsCardRecord {
  directionalId: string;
  caseId: string;
  direction: DirectionId;
  stage: SrsStage;
  stageStreak: number;
  fsrsCard: SerializedFsrsCard | null;
  dueAt: number;
  habitFlagged: boolean;
  habitDriftCount: number;
  medianRecogMs: number | null;
  medianExecMs: number | null;
  reps: number;
  /** Aggregated real-solve performance profile evaluated automatically from Playground history. */
  playgroundStats?: CaseSolveHistoryStats;
  /** Optional timestamp until which this case is temporarily snoozed from Smart SRS suggestions. */
  snoozedUntil?: number;
  updatedAt: number;
}

export interface ReviewLogRecord {
  id?: number;
  directionalId: string;
  timestamp: number;
  rating: 1 | 2 | 3 | 4;
  recogMs: number;
  execMs: number;
  source: 'training' | 'playground-habit' | 'playground-solve';
}

export interface DeviceRecord {
  id: string;
  name: string;
  macAddress: string;
  lastConnectedAt: number;
}

export interface SettingsEntry {
  key: string;
  value: unknown;
}

export interface AppSettings {
  activeSessionId: string;
  cubeMode: CubeMode;
  gyroEnabled: boolean;
  hideTimerWhileSolving: boolean;
  showScramblePreview: boolean;
  crossColorMode: CrossColorMode;
  topFace: FaceChar;
  inspectionEnabled: boolean;
  soundEnabled: boolean;
  solveSounds: boolean;
  inspectionSounds: boolean;
  readySounds: boolean;
  trainingSounds: boolean;
  timerHoldMs: number;
  u8AbortMode: U8AbortMode;
  autoPenalizeOverturns: boolean;
  wcaNotation: boolean;
  scrambleTextScale: number;
  showChessQualityTags: boolean;
  showRefreshSuggestions: boolean;
  showLearnSuggestions: boolean;
  showGyroInPlayground: boolean;
  showGyroInTraining: boolean;
  gyroDriftCorrection: boolean;
  handScrambleDoneButton: boolean;
  handScrambleF4Finish: boolean;
  successAnimation: boolean;
  hoverAnimation: boolean;
  habitStmThreshold: number;
  habitTimePctThreshold: number;
  targetTps: number;
  strictAlgDrill: boolean;
  gestureConfig: GestureConfig;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  activeSessionId: 'default-session',
  cubeMode: 'smart',
  gyroEnabled: true,
  hideTimerWhileSolving: false,
  showScramblePreview: true,
  crossColorMode: 'white',
  topFace: 'D',
  inspectionEnabled: false,
  soundEnabled: true,
  solveSounds: true,
  inspectionSounds: true,
  readySounds: false,
  trainingSounds: false,
  timerHoldMs: 300,
  u8AbortMode: 'cancel',
  autoPenalizeOverturns: true,
  wcaNotation: false,
  scrambleTextScale: 100,
  showChessQualityTags: true,
  showRefreshSuggestions: true,
  showLearnSuggestions: true,
  showGyroInPlayground: true,
  showGyroInTraining: true,
  gyroDriftCorrection: false,
  handScrambleDoneButton: true,
  handScrambleF4Finish: true,
  successAnimation: true,
  hoverAnimation: true,
  habitStmThreshold: 1,
  habitTimePctThreshold: 15,
  targetTps: 4.5,
  strictAlgDrill: true,
  gestureConfig: structuredClone(DEFAULT_GESTURE_CONFIG),
};

export type TrainerDb = Dexie & {
  sessions: EntityTable<SessionRecord, 'id'>;
  solves: EntityTable<SolveRecord, 'id'>;
  solveDetails: EntityTable<SolveDetailRecord, 'solveId'>;
  algPreferences: EntityTable<AlgPreferenceRecord, 'directionalId'>;
  customCases: EntityTable<CustomCaseRecord, 'id'>;
  srsCards: EntityTable<SrsCardRecord, 'directionalId'>;
  reviewLogs: EntityTable<ReviewLogRecord, 'id'>;
  devices: EntityTable<DeviceRecord, 'id'>;
  settings: EntityTable<SettingsEntry, 'key'>;
  trainingDecks: EntityTable<TrainingDeckRecord, 'id'>;
};

export function createTrainerDb(name = 'cfop-gan-i4-db'): TrainerDb {
  const db = new Dexie(name) as TrainerDb;
  db.version(1).stores({
    sessions: 'id, name, createdAt',
    solves: 'id, sessionId, timestamp, penalty',
    solveDetails: 'solveId',
    algPreferences: 'directionalId, caseId, direction, starred',
    customCases: 'id, group, updatedAt',
    srsCards: 'directionalId, caseId, direction, stage, habitFlagged, dueAt',
    reviewLogs: '++id, directionalId, timestamp, source',
    devices: 'id, name, macAddress, lastConnectedAt',
    settings: 'key',
  });
  db.version(2).stores({
    sessions: 'id, name, createdAt',
    solves: 'id, sessionId, timestamp, penalty',
    solveDetails: 'solveId',
    algPreferences: 'directionalId, caseId, direction, starred',
    customCases: 'id, group, updatedAt',
    srsCards: 'directionalId, caseId, direction, stage, habitFlagged, dueAt',
    reviewLogs: '++id, directionalId, timestamp, source',
    devices: 'id, name, macAddress, lastConnectedAt',
    settings: 'key',
    trainingDecks: 'id, name, updatedAt',
  });
  return db;
}

let sharedDb: TrainerDb | null = null;

export function getTrainerDb(): TrainerDb {
  if (!sharedDb) {
    sharedDb = createTrainerDb();
  }
  return sharedDb;
}
