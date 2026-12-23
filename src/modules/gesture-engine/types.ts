import { type FaceChar } from '../cube-engine';

export type GestureId4 = 'U4' | 'D4' | 'R4' | 'L4' | 'F4' | 'B4';

export type GestureId8 = 'U8' | 'D8' | 'R8' | 'L8' | 'F8' | 'B8';

export type GestureId = GestureId4 | GestureId8;

export type GestureContext =
  | 'playground-idle'
  | 'playground-solving'
  | 'training-learn'
  | 'training-drill'
  | 'algorithms';

export type GestureAction =
  | 'NONE'
  // Global / Navigation
  | 'RESET_GYRO'
  | 'RESET_CUBE'
  | 'NAV_BACK'
  | 'NAV_PLAYGROUND'
  | 'NAV_TRAINING'
  | 'NAV_ALGORITHMS'
  // Playground
  | 'PLAYGROUND_NEXT_SCRAMBLE'
  | 'PLAYGROUND_PREV_SCRAMBLE'
  | 'PLAYGROUND_DELETE_LAST_SOLVE'
  | 'PLAYGROUND_TOGGLE_PLUS2'
  | 'PLAYGROUND_TOGGLE_DNF'
  | 'PLAYGROUND_OPEN_ANALYSIS'
  | 'PLAYGROUND_STAR_FLAGGED_CASE'
  | 'PLAYGROUND_TOGGLE_INSPECTION'
  | 'PLAYGROUND_START_HABIT_DRILL'
  | 'PLAYGROUND_ABORT_SOLVE'
  // Training
  | 'TRAINING_START_PAUSE'
  | 'TRAINING_RETRY_SETUP'
  | 'TRAINING_NEXT_CASE'
  | 'TRAINING_REPEAT_CASE'
  | 'TRAINING_TOGGLE_HINT'
  | 'TRAINING_TOGGLE_STAR'
  | 'TRAINING_SWITCH_MODE'
  | 'TRAINING_SRS_EASY'
  | 'TRAINING_SRS_AGAIN'
  // Algorithms
  | 'ALGS_CYCLE_DIR_NEXT'
  | 'ALGS_CYCLE_DIR_PREV'
  | 'ALGS_NEXT_CASE'
  | 'ALGS_PREV_CASE'
  | 'ALGS_TOGGLE_PLAY'
  | 'ALGS_TOGGLE_STAR';

export type ContextGestureMap = Record<GestureId8, GestureAction>;

export type EditableGestureContext = Exclude<GestureContext, 'playground-solving'>;

export interface GestureConfig {
  enabled: boolean;
  windowMs: number;
  abortWindowMs: number;
  cooldownMs: number;
  showHud: boolean;
  maps: Record<EditableGestureContext, ContextGestureMap>;
}

export interface PartialGestureConfig {
  enabled?: boolean;
  windowMs?: number;
  abortWindowMs?: number;
  cooldownMs?: number;
  showHud?: boolean;
  maps?: Partial<Record<EditableGestureContext, Partial<ContextGestureMap>>>;
}

export interface GestureMoveInput {
  face: FaceChar;
  direction: 1 | -1;
  timestampMs: number;
}

export interface GestureTrigger {
  gesture: GestureId;
  action: GestureAction;
  context: GestureContext;
  timestampMs: number;
}

export const ALL_6_GESTURES: readonly GestureId8[] = [
  'U8',
  'D8',
  'R8',
  'L8',
  'F8',
  'B8',
];

export const SIDE_4_GESTURES: readonly GestureId8[] = [
  'R8',
  'L8',
  'F8',
  'B8',
];
