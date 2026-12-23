import type { StateCreator } from 'zustand';
import {
  createScrambleTracker,
  generateCfopScramble,
  isSolved,
  reconcileScrambleTrackerWithFacelets,
  type CfopScramblePreset,
  type DirectionId,
  type Quaternion,
  type ScrambleTrackerState,
} from '../../modules/cube-engine';
import type { CaseLookupIndex, CatalogCase } from '../../modules/alg-catalog';
import type { PostSolveSuggestion } from '../../modules/cfop-analyzer';
import type {
  ConnectionStatus,
  CubeMoveEvent,
  SmartCubeClient,
} from '../../modules/gan-ble';
import type {
  GestureContext,
  GestureDetector,
  GestureTrigger,
} from '../../modules/gesture-engine';
import type {
  AppLocation,
  AppRoute,
  DataSubRoute,
  SettingsSectionId,
} from '../../modules/router/appRouter';
import type {
  AppSettings,
  CubeMode,
  HabitFindingRecord,
  SessionRecord,
  SessionScrambleType,
  SolveDetailRecord,
  SolvePenalty,
  SolveRecord,
  TimedGyroFrame,
  TimedMove,
  TrainerDb,
} from '../../modules/storage-backup';

export type { AppLocation, AppRoute, DataSubRoute, SettingsSectionId };
export type TimerPhase = 'idle' | 'holding' | 'ready' | 'inspection' | 'solving' | 'finished';
export type TimerTriggerSource = 'manual' | 'cube';

export interface ToastNotice {
  id: number;
  message: string;
  tone: 'info' | 'optimal' | 'warning' | 'danger';
}

export interface MacPromptState {
  deviceName: string;
  resolve: (mac: string | null) => void;
}

export interface AlgorithmDeepLink {
  caseId: string;
  direction?: DirectionId;
  nonce: number;
}

export interface CreateSessionOptions {
  inspectionEnabled?: boolean;
  incognito?: boolean;
  scrambleType?: SessionScrambleType;
  scramblePreset?: CfopScramblePreset;
  customScrambles?: string[];
}

export type ExternalMoveListener = (move: CubeMoveEvent) => void;
export type ExternalGestureListener = (trigger: GestureTrigger) => void;
export type BackHandler = () => boolean;

export interface UiSlice {
  route: AppRoute;
  routeHistory: AppRoute[];
  dataSubRoute: DataSubRoute;
  settingsSection: SettingsSectionId;
  settings: AppSettings;
  macPrompt: MacPromptState | null;
  syncModalOpen: boolean;
  testerModalOpen: boolean;
  sessionsSheetOpen: boolean;
  pendingAlgorithmTarget: AlgorithmDeepLink | null;
  toast: ToastNotice | null;
  backHandlers: BackHandler[];

  setRoute: (
    route: AppRoute,
    options?: { isBack?: boolean; fromPopState?: boolean; replaceUrl?: boolean },
  ) => void;
  setDataSubRoute: (
    dataSubRoute: DataSubRoute,
    options?: { fromPopState?: boolean; replaceUrl?: boolean },
  ) => void;
  setSettingsSection: (
    section: SettingsSectionId,
    options?: { fromPopState?: boolean; replaceUrl?: boolean },
  ) => void;
  syncFromBrowserLocation: () => void;
  navigateBack: () => void;
  registerBackHandler: (fn: BackHandler) => () => void;
  showToast: (message: string, tone?: ToastNotice['tone']) => void;
  submitMacPrompt: (mac: string | null) => void;
  setSyncModalOpen: (open: boolean) => void;
  setTesterModalOpen: (open: boolean) => void;
  setSessionsSheetOpen: (open: boolean) => void;
  openAlgorithmCase: (caseId: string, direction?: DirectionId) => void;
  clearPendingAlgorithmTarget: () => void;
  saveSettingsPatch: (patch: Partial<AppSettings>) => Promise<void>;
}

export interface BleSlice {
  client: SmartCubeClient | null;
  isMockCube: boolean;
  connectionStatus: ConnectionStatus;
  connectionError: string | null;
  unexpectedDisconnect: boolean;
  lastConnectedDeviceName: string | null;
  lastConnectedWasMock: boolean;
  deviceName: string | null;
  batteryLevel: number | null;
  facelets: string;
  lastCubeMove: string | null;
  quaternion: Quaternion | null;
  gyroStraightFront: boolean;
  gestureDetector: GestureDetector;
  externalMoveListeners: Set<ExternalMoveListener>;
  externalGestureListeners: Set<ExternalGestureListener>;

  connectSmartCube: (useMock?: boolean) => Promise<void>;
  reconnectSmartCube: () => Promise<void>;
  dismissUnexpectedDisconnect: () => void;
  disconnectSmartCube: () => Promise<void>;
  setCubeMode: (mode: CubeMode) => Promise<void>;
  setGyroEnabled: (enabled: boolean) => Promise<void>;
  confirmSyncCorrect: () => void;
  markCubeSolvedAndCloseSync: () => Promise<void>;
  resetCubeState: () => Promise<void>;
  resetGyro: (options?: { alignFrontGreenUpWhite?: boolean }) => void;
  registerMoveListener: (fn: ExternalMoveListener) => () => void;
  registerGestureListener: (fn: ExternalGestureListener) => () => void;
}

export interface PlaygroundSlice {
  scramble: string;
  scrambleHistory: string[];
  scrambleHistoryIdx: number;
  scrambleTracker: ScrambleTrackerState;
  scrambleProgressIdx: number;
  scrambleCompleted: boolean;
  timerPhase: TimerPhase;
  activeTimerTrigger: TimerTriggerSource;
  manualHoldReady: boolean;
  timerStartHostMs: number | null;
  elapsedMs: number;
  inspectionElapsedSec: number;
  inspectionRemainingSec: number;
  inspectionPenalty: SolvePenalty;
  activeSolveIsSmartCube: boolean;
  activeSolveMoves: TimedMove[];
  lastSolveCompletedAtMs: number | null;
  lastSolveId: string | null;
  lastSolveDetail: SolveDetailRecord | null;
  postSolveSuggestions: PostSolveSuggestion[];

  resetPlaygroundState: () => void;
  nextScramble: () => Promise<void>;
  prevScramble: () => void;
  setScramble: (scramble: string) => void;
  setSessionScramblePreset: (preset: CfopScramblePreset) => Promise<void>;
  finishHandScramble: () => void;
  setTimerPhase: (phase: TimerPhase) => void;
  setManualHoldReady: (ready: boolean) => void;
  startTimerNow: (isSmartCube?: boolean, firstMove?: TimedMove) => void;
  stopTimerNow: (isSmartCube?: boolean) => Promise<void>;
  abortActiveSolve: (reason?: string) => Promise<void>;
  updateElapsedMs: (ms: number) => void;
  setInspectionRemainingSec: (sec: number) => void;
  setInspectionProgress: (elapsedSec: number, penalty: SolvePenalty) => void;
  dismissTopSuggestion: () => void;
  clearSuggestions: () => void;
  starFlaggedCase: (finding: HabitFindingRecord) => Promise<void>;
}

export interface SessionSlice {
  initialized: boolean;
  db: TrainerDb;
  coreCases: CatalogCase[];
  lookupIndex: CaseLookupIndex | null;
  sessions: SessionRecord[];
  activeSessionId: string;
  solves: SolveRecord[];
  incognitoDetails: Record<string, SolveDetailRecord>;
  habitQueueCount: number;
  dueSrsCount: number;
  selectedSolveId: string | null;
  selectedSolveDetail: SolveDetailRecord | null;

  init: (customDb?: TrainerDb) => Promise<void>;
  selectSession: (sessionId: string) => Promise<void>;
  createSession: (name: string, options?: CreateSessionOptions) => Promise<void>;
  removeSession: (sessionId: string) => Promise<void>;
  clearSessionSolves: (sessionId?: string) => Promise<number>;
  setSessionIncognito: (sessionId: string, incognito: boolean) => Promise<void>;
  toggleSolvePenalty: (solveId: string, penalty: SolvePenalty) => Promise<void>;
  removeSolve: (solveId: string) => Promise<void>;
  removeSolvesBulk: (solveIds: readonly string[]) => Promise<void>;
  openSolveDetail: (solveId: string | null) => Promise<void>;
  refreshSrsCounters: () => Promise<void>;
}

export type AppState = UiSlice & BleSlice & PlaygroundSlice & SessionSlice;
export type AppSliceCreator<T> = StateCreator<AppState, [], [], T>;

// === Shared zero-React-rerender solve clock & GAN i4 IMU recording buffers ===

let algDeepLinkCounter = 0;
let activeSolveClockAnchor: { hostMs: number; cubeMs: number } | null = null;
let lastResolvedSolveMoveTs: number | null = null;
let activeSolveGyroFrames: TimedGyroFrame[] = [];

const GYRO_RECORD_MIN_INTERVAL_MS = 45;
const GYRO_RECORD_MIN_QUAT_DIFF = 0.002;
const GYRO_RECORD_HEARTBEAT_MS = 250;
const GYRO_RECORD_MAX_FRAMES = 1800;

export function nextAlgDeepLinkNonce(): number {
  return ++algDeepLinkCounter;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function resetActiveSolveGyroFrames(): void {
  activeSolveGyroFrames = [];
}

export function pushActiveSolveGyroFrame(tMs: number, q: Quaternion, force = false): void {
  if (activeSolveGyroFrames.length >= GYRO_RECORD_MAX_FRAMES) return;
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  const norm: [number, number, number, number] =
    len < 1e-8
      ? [0, 0, 0, 1]
      : [round4(q[0] / len), round4(q[1] / len), round4(q[2] / len), round4(q[3] / len)];
  const clampedT = Math.max(0, Math.round(tMs));
  const prev = activeSolveGyroFrames[activeSolveGyroFrames.length - 1];
  if (!force && prev) {
    const dt = clampedT - prev.tMs;
    if (dt < GYRO_RECORD_MIN_INTERVAL_MS) return;
    const dot = Math.abs(
      prev.q[0] * norm[0] +
        prev.q[1] * norm[1] +
        prev.q[2] * norm[2] +
        prev.q[3] * norm[3],
    );
    const diff = 1 - Math.min(1, dot);
    if (diff < GYRO_RECORD_MIN_QUAT_DIFF && dt < GYRO_RECORD_HEARTBEAT_MS) {
      return;
    }
  }
  if (prev && clampedT <= prev.tMs) {
    activeSolveGyroFrames[activeSolveGyroFrames.length - 1] = { tMs: prev.tMs, q: norm };
    return;
  }
  activeSolveGyroFrames.push({ tMs: clampedT, q: norm });
}

export function snapshotActiveSolveGyroFrames(
  durationMs: number,
  finalLiveGyro: Quaternion | null,
): TimedGyroFrame[] | undefined {
  if (finalLiveGyro && activeSolveGyroFrames.length > 0) {
    pushActiveSolveGyroFrame(durationMs, finalLiveGyro, true);
  }
  const copy = activeSolveGyroFrames.length > 0 ? [...activeSolveGyroFrames] : undefined;
  activeSolveGyroFrames = [];
  return copy;
}

export function resolvePreciseMoveTimestampMs(
  hostMs: number,
  cubeTimestampMs: number | null,
  isFirstMoveOfSolve: boolean,
): number {
  if (isFirstMoveOfSolve) {
    activeSolveClockAnchor =
      cubeTimestampMs !== null && Number.isFinite(cubeTimestampMs)
        ? { hostMs, cubeMs: cubeTimestampMs }
        : null;
    lastResolvedSolveMoveTs = hostMs;
    return hostMs;
  }

  let resolved = hostMs;
  if (cubeTimestampMs !== null && Number.isFinite(cubeTimestampMs)) {
    if (!activeSolveClockAnchor) {
      activeSolveClockAnchor = { hostMs, cubeMs: cubeTimestampMs };
      resolved = hostMs;
    } else {
      const deltaCube = cubeTimestampMs - activeSolveClockAnchor.cubeMs;
      if (deltaCube >= 0 && deltaCube <= 600_000) {
        resolved = activeSolveClockAnchor.hostMs + deltaCube;
      }
    }
  } else if (lastResolvedSolveMoveTs !== null) {
    resolved = Math.max(
      lastResolvedSolveMoveTs + 1,
      Math.min(hostMs, lastResolvedSolveMoveTs + 45),
    );
  }

  if (lastResolvedSolveMoveTs !== null && resolved < lastResolvedSolveMoveTs) {
    resolved = lastResolvedSolveMoveTs;
  }
  lastResolvedSolveMoveTs = resolved;
  return resolved;
}

export function resetSolveClockAnchor(): void {
  activeSolveClockAnchor = null;
  lastResolvedSolveMoveTs = null;
}

export function getCurrentGestureContext(route: AppRoute, timerPhase: TimerPhase): GestureContext {
  if (route === 'playground') {
    return timerPhase === 'solving' ? 'playground-solving' : 'playground-idle';
  }
  if (route === 'training') return 'training-drill';
  if (route === 'algorithms') return 'algorithms';
  return 'playground-idle';
}

export function getActiveSession(
  state: Pick<AppState, 'sessions' | 'activeSessionId'>,
): SessionRecord | undefined {
  return state.sessions.find((s) => s.id === state.activeSessionId);
}

export async function generateScrambleForSession(
  session: SessionRecord | undefined,
  solveCount: number,
  crossColorMode: AppSettings['crossColorMode'] = 'white',
): Promise<string> {
  if (session?.scrambleType === 'hand') {
    return '';
  }
  if (
    session?.scrambleType === 'custom' &&
    session.customScrambles &&
    session.customScrambles.length > 0
  ) {
    return session.customScrambles[solveCount % session.customScrambles.length]!;
  }
  return generateCfopScramble({
    preset: session?.scramblePreset ?? 'wca',
    crossColorMode,
  });
}

export interface PlaygroundReconcileResult {
  scrambleTracker: ScrambleTrackerState;
  scrambleProgressIdx: number;
  scrambleCompleted: boolean;
  timerPhase: TimerPhase;
  manualHoldReady: boolean;
  inspectionElapsedSec?: number;
  inspectionRemainingSec?: number;
  inspectionPenalty?: SolvePenalty;
  transitionedToReady: boolean;
}

export function buildPlaygroundReconcilePatch(params: {
  scramble: string;
  baseTracker: ScrambleTrackerState;
  facelets: string;
  activeSess: SessionRecord | undefined;
  settings: AppSettings;
  connectionStatus: ConnectionStatus;
  timerPhase: TimerPhase;
  manualHoldReady: boolean;
  allowDropFromReady?: boolean;
}): PlaygroundReconcileResult {
  const {
    scramble,
    baseTracker,
    facelets,
    activeSess,
    settings,
    connectionStatus,
    timerPhase,
    manualHoldReady,
    allowDropFromReady = false,
  } = params;

  const isHand = activeSess?.scrambleType === 'hand';
  const canSmartReconcile =
    connectionStatus === 'connected' &&
    settings.cubeMode === 'smart' &&
    !isHand &&
    timerPhase !== 'solving' &&
    timerPhase !== 'holding' &&
    !manualHoldReady &&
    baseTracker.tokens.length > 0 &&
    !isSolved(baseTracker.expectedFacelets);

  if (!canSmartReconcile) {
    return {
      scrambleTracker: baseTracker,
      scrambleProgressIdx: baseTracker.tokenIdx,
      scrambleCompleted: isHand || baseTracker.completed,
      timerPhase,
      manualHoldReady,
      transitionedToReady: false,
    };
  }

  const reconciled = reconcileScrambleTrackerWithFacelets(baseTracker, facelets);
  const useInspection = activeSess?.inspectionEnabled ?? settings.inspectionEnabled;

  if (reconciled.completed) {
    const alreadyReady = timerPhase === 'ready' || timerPhase === 'inspection';
    return {
      scrambleTracker: reconciled,
      scrambleProgressIdx: reconciled.tokens.length,
      scrambleCompleted: true,
      timerPhase: alreadyReady ? timerPhase : useInspection ? 'inspection' : 'ready',
      manualHoldReady: false,
      ...(alreadyReady
        ? {}
        : {
            inspectionElapsedSec: 0,
            inspectionRemainingSec: 15,
            inspectionPenalty: 'none' as const,
          }),
      transitionedToReady: !alreadyReady,
    };
  }

  if (isSolved(facelets)) {
    const fresh = createScrambleTracker(scramble);
    const shouldClearReady = timerPhase === 'ready' || timerPhase === 'inspection';
    return {
      scrambleTracker: fresh,
      scrambleProgressIdx: 0,
      scrambleCompleted: false,
      timerPhase: shouldClearReady ? 'idle' : timerPhase,
      manualHoldReady: false,
      ...(shouldClearReady
        ? {
            inspectionElapsedSec: 0,
            inspectionRemainingSec: 15,
            inspectionPenalty: 'none' as const,
          }
        : {}),
      transitionedToReady: false,
    };
  }

  const dropReady = allowDropFromReady && (timerPhase === 'ready' || timerPhase === 'inspection');
  return {
    scrambleTracker: reconciled,
    scrambleProgressIdx: reconciled.tokenIdx,
    scrambleCompleted: false,
    timerPhase: dropReady ? 'idle' : timerPhase,
    manualHoldReady: false,
    ...(dropReady
      ? {
          inspectionElapsedSec: 0,
          inspectionRemainingSec: 15,
          inspectionPenalty: 'none' as const,
        }
      : {}),
    transitionedToReady: false,
  };
}

export function buildLocationFromState(state: {
  route: AppRoute;
  dataSubRoute: DataSubRoute;
  settingsSection: SettingsSectionId;
}): AppLocation {
  switch (state.route) {
    case 'playground':
      return { route: 'playground' };
    case 'training':
      return { route: 'training' };
    case 'algorithms':
      return { route: 'algorithms', dataView: state.dataSubRoute };
    case 'settings':
      return { route: 'settings', section: state.settingsSection };
  }
}
