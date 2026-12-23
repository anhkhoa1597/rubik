import { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  FlaskConical,
  RefreshCw,
  Repeat,
  RotateCcw,
  Settings2,
  Shuffle,
  SkipForward,
  Star,
  Target,
  Zap,
} from 'lucide-react';
import {
  Cube3D,
  SOLVED_FACELETS,
  applyAlg,
  expandToPhysicalOuterMoves,
  formatAlg,
  formatAlgString,
  getAlgStartSetup,
  invertAlg,
  mapAlgZ2,
  mapMoveZ2,
} from '../../modules/cube-engine';
import {
  ALL_6_GESTURES,
  type GestureAction,
  type GestureId4,
} from '../../modules/gesture-engine';
import { MockGanCubeClient } from '../../modules/gan-ble';
import { RATING_LABELS, type TrainingMode } from '../../modules/srs-training';
import { GestureHud } from '../../components/GestureHud';
import { ScrambleTokenSequence } from '../../components/ScrambleTokenSequence';
import { CaseSvgPreview } from '../algorithms/CaseSvgPreview';
import { useAppStore } from '../../stores/useAppStore';
import { type DrillRepEntry, useTrainingStore } from './useTrainingStore';

function formatSec(ms: number): string {
  return `${(ms / 1000).toFixed(2)}s`;
}

function computeTrimmedAverage(values: readonly number[], size: number): number | null {
  if (values.length < size) return null;
  const slice = values.slice(-size).sort((a, b) => a - b);
  const trim = Math.max(1, Math.ceil(size * 0.05));
  const mid = slice.slice(trim, size - trim);
  if (mid.length === 0) return null;
  return Math.round(mid.reduce((acc, v) => acc + v, 0) / mid.length);
}

function computeDrillSummary(reps: readonly DrillRepEntry[]): {
  count: number;
  meanMs: number | null;
  bestMs: number | null;
  ao5Ms: number | null;
  ao12Ms: number | null;
  avgTps: number | null;
  accuracyPct: number;
} {
  const count = reps.length;
  if (count === 0) {
    return {
      count: 0,
      meanMs: null,
      bestMs: null,
      ao5Ms: null,
      ao12Ms: null,
      avgTps: null,
      accuracyPct: 100,
    };
  }
  const execTimes: number[] = [];
  let sumMs = 0;
  let sumTps = 0;
  let best = Number.POSITIVE_INFINITY;
  let matched = 0;
  for (const r of reps) {
    const ms = r.executionMs > 0 ? r.executionMs : r.totalMs;
    execTimes.push(ms);
    sumMs += ms;
    sumTps += r.tps;
    if (ms < best) best = ms;
    if (r.matchedSavedAlg) matched++;
  }
  return {
    count,
    meanMs: Math.round(sumMs / count),
    bestMs: best,
    ao5Ms: computeTrimmedAverage(execTimes, 5),
    ao12Ms: computeTrimmedAverage(execTimes, 12),
    avgTps: Number((sumTps / count).toFixed(1)),
    accuracyPct: Math.round((matched / count) * 100),
  };
}

export function ActiveDrillView() {
  const {
    deck,
    currentIndex,
    mode,
    queueMode,
    strictAlgMode,
    loopRound,
    drillRepsByCase,
    drillProgress,
    lastDrillFeedback,
    activeCustomDeckName,
    repState,
    showHint,
    lastOutcome,
    exitSession,
    selectCaseIndex,
    clearDrillReps,
    nextCase,
    repeatCase,
    cycleScramble,
    skipSetup,
    toggleHint,
    toggleCurrentStar,
    overrideRating,
    setLiveQueueMode,
    setLiveTrainingMode,
    setStrictAlgMode,
  } = useTrainingStore();

  const {
    connectionStatus,
    client,
    isMockCube,
    facelets,
    lastCubeMove,
    gyroStraightFront,
    settings,
    connectSmartCube,
    resetCubeState,
  } = useAppStore(
    useShallow((s) => ({
      connectionStatus: s.connectionStatus,
      client: s.client,
      isMockCube: s.isMockCube,
      facelets: s.facelets,
      lastCubeMove: s.lastCubeMove,
      gyroStraightFront: s.gyroStraightFront,
      settings: s.settings,
      connectSmartCube: s.connectSmartCube,
      resetCubeState: s.resetCubeState,
    })),
  );

  const [fadeHintUnlocked, setFadeHintUnlocked] = useState(false);
  const [casePickerOpen, setCasePickerOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);

  const item = deck[currentIndex];
  const isMockUrl =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('mockCube') === '1';

  // Auto-reveal first trigger hint in Fade stage after 2.5s hesitation
  useEffect(() => {
    setFadeHintUnlocked(false);
    if (!repState || repState.stage !== 'fade' || repState.phase !== 'ready') return;
    const id = window.setTimeout(() => setFadeHintUnlocked(true), 2500);
    return () => window.clearTimeout(id);
  }, [repState?.stage, repState?.phase, currentIndex, repState]);

  const currentCaseReps = useMemo(
    () => (item ? (drillRepsByCase[item.directionalId] ?? []) : []),
    [item, drillRepsByCase],
  );
  const drillSummary = useMemo(() => computeDrillSummary(currentCaseReps), [currentCaseReps]);

  if (!item || !repState) return null;

  const isDrillQueue = queueMode === 'drill';
  const QueueIcon =
    queueMode === 'random' ? Shuffle : queueMode === 'loop' ? Repeat : Target;
  const queueBadgeText =
    queueMode === 'random'
      ? 'Ngẫu nhiên'
      : queueMode === 'loop'
        ? `Loop · V${loopRound}`
        : drillSummary.count > 0
          ? `Drill · ${drillSummary.count} lượt`
          : 'Drill';

  const dirLabel = item.directionalCase.mode === 'angle' ? `${item.direction}°` : item.direction;
  const isBlind = repState.stage === 'review';
  const trainingGestureMap = settings.gestureConfig.maps[isBlind ? 'training-drill' : 'training-learn'];
  const findGesture = (action: GestureAction): GestureId4 | null =>
    ALL_6_GESTURES.find((g) => trainingGestureMap[g] === action) ?? null;

  const hintGesture = findGesture('TRAINING_TOGGLE_HINT');
  const nextGesture = findGesture('TRAINING_NEXT_CASE');
  const repeatGesture = findGesture('TRAINING_REPEAT_CASE');
  const starGesture = findGesture('TRAINING_TOGGLE_STAR');
  const againGesture = findGesture('TRAINING_SRS_AGAIN');
  const easyGesture = findGesture('TRAINING_SRS_EASY');

  const liveGyroInTraining =
    connectionStatus === 'connected' && settings.gyroEnabled && settings.showGyroInTraining;
  const cubeFacelets =
    connectionStatus === 'connected'
      ? facelets
      : isDrillQueue
        ? SOLVED_FACELETS
        : repState.phase === 'result'
          ? SOLVED_FACELETS
          : applyAlg(SOLVED_FACELETS, mapAlgZ2(item.directionalCase.setup));

  const stageLabel =
    repState.stage === 'learn'
      ? 'LEARN'
      : repState.stage === 'fade'
        ? 'FADE'
        : 'BLIND';

  const maskRecognitionPreview =
    !isDrillQueue &&
    isBlind &&
    (repState.phase === 'ready' || repState.phase === 'executing') &&
    !showHint;

  // Always render the recognition diagram in the EXACT starting orientation (U=Yellow, F=Green)
  // needed to execute `item.selectedMoves` directly — matching the live 3D cube sticker-for-sticker!
  const execPreviewSetup = getAlgStartSetup(item.selectedMoves, item.directionalCase.previewSetup);

  const lastDrillIsBest =
    Boolean(lastDrillFeedback) &&
    drillSummary.count > 1 &&
    drillSummary.bestMs === lastDrillFeedback!.executionMs;

  const handleMockTraining = async (kind: 'setup' | 'wrong' | 'solve' | 'drillRep') => {
    let mock = client instanceof MockGanCubeClient ? client : null;
    if (!mock) {
      await connectSmartCube(true);
      const c = useAppStore.getState().client;
      mock = c instanceof MockGanCubeClient ? c : null;
    }
    if (!mock) return;

    const latestRep = useTrainingStore.getState().repState;
    const latestItem = useTrainingStore.getState().deck[useTrainingStore.getState().currentIndex];
    if (!latestRep || !latestItem) return;

    if (kind === 'drillRep') {
      // Muscle-memory Drill: emit the target algorithm directly from ANY current cube state!
      const physExecAlg = mapAlgZ2(expandToPhysicalOuterMoves(latestItem.selectedMoves));
      mock.emitAlg(physExecAlg, { startTimestampMs: Date.now(), stepMs: 75 });
      return;
    }

    if (kind === 'setup') {
      await mock.resetCube();
      const setupAlg =
        latestRep.setup.remainingSetupMoves.join(' ') || latestRep.activeSetupScramble;
      mock.emitAlg(mapAlgZ2(setupAlg), { startTimestampMs: Date.now(), stepMs: 25 });
    } else if (kind === 'wrong') {
      if (!isDrillQueue && latestRep.phase !== 'setup') {
        repeatCase();
        await mock.resetCube();
      }
      const nextMove =
        useTrainingStore.getState().repState?.setup.remainingSetupMoves[0] ?? '';
      const wrongCfopFace = nextMove.startsWith('F') ? 'B' : 'F';
      const physWrong = mapMoveZ2(wrongCfopFace)[0] as 'U' | 'R' | 'F' | 'D' | 'L' | 'B';
      mock.emitQuarterMove(physWrong, 1, Date.now());
    } else if (kind === 'solve') {
      if (latestRep.phase === 'setup') {
        skipSetup();
      }
      const physSetupState = applyAlg(SOLVED_FACELETS, mapAlgZ2(latestRep.activeSetupScramble));
      mock.setFacelets(physSetupState);
      const undoAuf = latestRep.randomAuf ? formatAlg(invertAlg(latestRep.randomAuf)) : '';
      const fullExec = undoAuf ? `${undoAuf} ${latestItem.selectedMoves}` : latestItem.selectedMoves;
      const physExecAlg = mapAlgZ2(expandToPhysicalOuterMoves(fullExec));
      mock.emitAlg(physExecAlg, { startTimestampMs: Date.now() + 450, stepMs: 70 });
    }
  };

  return (
    <div
      className={`w-full mx-auto px-3 sm:px-6 py-3 sm:py-5 flex-1 flex flex-col gap-5 ${
        isDrillQueue ? 'max-w-5xl' : 'max-w-3xl'
      }`}
    >
      {/* Single Clean Top Bar */}
      <div className="relative w-full flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={exitSession}
            className="min-h-10 px-2.5 inline-flex items-center gap-1.5 rounded-xl text-xs font-medium text-[var(--color-muted-foreground)] hover:bg-[var(--color-surface)] hover:text-[var(--color-foreground)] cursor-pointer shrink-0 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="hidden sm:inline">Chọn phiên</span>
          </button>
          {activeCustomDeckName && (
            <span className="hidden md:inline text-xs text-[var(--color-muted-foreground)] truncate max-w-[160px]">
              · {activeCustomDeckName}
            </span>
          )}
        </div>

        {/* Center Case Switcher Pill + Queue Badge */}
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            data-testid="case-switcher-btn"
            onClick={() => {
              if (deck.length > 1) {
                setOptionsOpen(false);
                setCasePickerOpen((v) => !v);
              }
            }}
            aria-expanded={casePickerOpen}
            className={`min-h-10 px-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] inline-flex items-center gap-1.5 min-w-0 transition-colors ${
              deck.length > 1
                ? 'hover:border-[var(--color-accent)]/60 cursor-pointer'
                : 'cursor-default'
            }`}
          >
            <span className="font-mono-tabular text-xs sm:text-sm font-semibold text-[var(--color-foreground)] truncate">
              {item.directionalCase.name}
            </span>
            <span className="rounded-md bg-[var(--color-accent)]/18 px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-[var(--color-accent)] shrink-0">
              {dirLabel}
            </span>
            <span className="font-mono-tabular text-[11px] text-[var(--color-muted-foreground)] shrink-0">
              {currentIndex + 1}/{deck.length}
            </span>
            {deck.length > 1 && (
              <ChevronDown className="h-3.5 w-3.5 text-[var(--color-muted-foreground)] shrink-0" />
            )}
          </button>

          <span
            data-testid="active-queue-mode-badge"
            className="hidden sm:inline-flex items-center gap-1 rounded-full border border-[var(--color-accent)]/35 bg-[var(--color-accent)]/10 px-2.5 py-1 font-mono-tabular text-[11px] font-semibold text-[var(--color-accent)] whitespace-nowrap shrink-0"
          >
            <QueueIcon className="h-3 w-3" />
            <span>{queueBadgeText}</span>
          </span>
        </div>

        {/* Right Controls: Star + Live Options */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => void toggleCurrentStar()}
            aria-label={item.starred ? 'Bỏ sao công thức' : 'Gắn sao công thức'}
            title={
              starGesture
                ? `${item.starred ? 'Bỏ sao' : 'Gắn sao'} (${starGesture})`
                : undefined
            }
            className="min-h-10 min-w-10 inline-flex items-center justify-center rounded-xl hover:bg-[var(--color-surface)] cursor-pointer transition-colors"
          >
            <Star
              className={`h-4 w-4 ${
                item.starred
                  ? 'fill-[var(--color-accent)] text-[var(--color-accent)]'
                  : 'text-[var(--color-muted-foreground)]'
              }`}
            />
          </button>

          <button
            type="button"
            onClick={() => {
              setCasePickerOpen(false);
              setOptionsOpen((v) => !v);
            }}
            aria-label="Tùy chỉnh chế độ tập"
            aria-expanded={optionsOpen}
            className={`min-h-10 min-w-10 inline-flex items-center justify-center rounded-xl border cursor-pointer transition-colors ${
              optionsOpen
                ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/12 text-[var(--color-accent)]'
                : 'border-transparent hover:bg-[var(--color-surface)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
            }`}
          >
            <Settings2 className="h-4 w-4" />
          </button>
        </div>

        {/* Floating Case Switcher Dropdown */}
        {casePickerOpen && deck.length > 1 && (
          <div
            data-testid="case-switcher-menu"
            className="absolute left-1/2 -translate-x-1/2 top-12 z-30 w-72 max-h-72 overflow-y-auto rounded-2xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-1.5 shadow-2xl"
          >
            <p className="px-2.5 py-1.5 text-[11px] font-medium text-[var(--color-muted-foreground)]">
              Chọn công thức trong phiên ({deck.length})
            </p>
            <div className="space-y-0.5">
              {deck.map((d, idx) => {
                const isCurr = idx === currentIndex;
                const dDir = d.directionalCase.mode === 'angle' ? `${d.direction}°` : d.direction;
                const caseRepCount = drillRepsByCase[d.directionalId]?.length ?? 0;
                return (
                  <button
                    key={d.directionalId}
                    type="button"
                    onClick={() => {
                      selectCaseIndex(idx);
                      setCasePickerOpen(false);
                    }}
                    className={`w-full min-h-11 px-2 py-1.5 rounded-xl flex items-center justify-between gap-2.5 text-left text-xs cursor-pointer transition-colors ${
                      isCurr
                        ? 'bg-[var(--color-accent)]/15 text-[var(--color-foreground)] font-semibold'
                        : 'text-[var(--color-muted-foreground)] hover:bg-[var(--color-background)] hover:text-[var(--color-foreground)]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5 min-w-0">
                      <span className="h-9 w-9 shrink-0 rounded-lg border border-white/[0.06] bg-[#121518] flex items-center justify-center">
                        <CaseSvgPreview
                          setup={getAlgStartSetup(d.selectedMoves, d.directionalCase.previewSetup)}
                          size={30}
                          subset={d.directionalCase.subset}
                          direction={d.direction}
                          cameraSlot={d.directionalCase.previewCamera}
                        />
                      </span>
                      <span className="font-mono-tabular truncate">{d.directionalCase.name}</span>
                      <span className="rounded bg-[var(--color-background)] px-1.5 py-0.5 font-mono-tabular text-[10px] text-[var(--color-accent)] shrink-0">
                        {dDir}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 shrink-0 font-mono-tabular text-[11px]">
                      {caseRepCount > 0 && (
                        <span className="text-[var(--color-optimal)]">{caseRepCount} lượt</span>
                      )}
                      {isCurr && <Check className="h-3.5 w-3.5 text-[var(--color-accent)]" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Floating Live Options Popover */}
        {optionsOpen && (
          <div
            data-testid="live-training-options"
            className="absolute right-0 top-12 z-30 w-72 rounded-2xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-3.5 shadow-2xl space-y-3"
          >
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-[var(--color-muted-foreground)]">
                Kiểu chạy
              </span>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    ['random', 'Ngẫu nhiên'],
                    ['loop', 'Lặp vòng'],
                    ['drill', 'Drill'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setLiveQueueMode(id)}
                    className={`min-h-9 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                      queueMode === id
                        ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-accent)] font-semibold'
                        : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-[var(--color-muted-foreground)]">
                Gợi ý ({stageLabel})
              </span>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    ['auto', 'Tự động'],
                    ['learn', 'Learn'],
                    ['drill', 'Blind'],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setLiveTrainingMode(m as TrainingMode)}
                    className={`min-h-9 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                      mode === m
                        ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-accent)] font-semibold'
                        : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {!isDrillQueue && (
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--color-border)]/70">
                <span className="text-xs font-medium text-[var(--color-foreground)]">Strict Alg</span>
                <button
                  type="button"
                  role="switch"
                  aria-label="Strict Alg"
                  aria-checked={strictAlgMode}
                  onClick={() => setStrictAlgMode(!strictAlgMode)}
                  className="min-h-9 min-w-11 inline-flex items-center justify-center cursor-pointer"
                >
                  <span
                    className={`relative h-6 w-11 rounded-full transition-colors flex items-center ${
                      strictAlgMode ? 'bg-[var(--color-accent)]' : 'bg-[var(--color-muted)]'
                    }`}
                  >
                    <span
                      className={`block h-4 w-4 rounded-full bg-white transition-transform ${
                        strictAlgMode ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ====================================================================
          MODE A: PURE MUSCLE-MEMORY CONTINUOUS DRILL (State-Agnostic, Exec-Only!)
          ==================================================================== */}
      {isDrillQueue ? (
        <div className="w-full flex-1 grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6 items-start">
          {/* Left Focused Muscle-Memory Stage */}
          <div className="flex flex-col items-center gap-5 min-w-0 lg:py-2">
            {/* Formula Hero + Live Move-by-Move Progress */}
            <div
              data-testid="drill-formula-strip"
              className="w-full flex flex-col items-center gap-2.5 text-center"
            >
              <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--color-muted-foreground)]">
                <Zap className="h-3.5 w-3.5 text-[var(--color-accent)]" />
                <span>Muscle Memory · Xoay liên tục từ mọi trạng thái cube (chỉ tính thời gian xoay)</span>
              </p>

              {showHint ? (
                <div className="max-w-xl flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5 px-2 font-mono-tabular text-xl sm:text-[26px] font-medium leading-snug">
                  {(drillProgress?.displayTokens ?? []).map((tok, idx) => {
                    const completed = drillProgress?.completedTokens ?? 0;
                    const active = drillProgress?.inProgress ?? false;
                    const isDone = idx < completed;
                    const isNext = active && idx === completed;
                    return (
                      <span
                        key={`${idx}-${tok}`}
                        className={`transition-all duration-100 ${
                          isDone
                            ? 'text-[var(--color-optimal)]'
                            : isNext
                              ? 'text-[var(--color-accent)] font-bold scale-105'
                              : active
                                ? 'text-[var(--color-foreground)]/55'
                                : 'text-[var(--color-foreground)]'
                        }`}
                      >
                        {formatAlgString(tok, settings.wcaNotation)}
                      </span>
                    );
                  })}
                </div>
              ) : (
                <p className="font-mono-tabular text-sm text-[var(--color-muted-foreground)]">
                  Đang ẩn công thức (Blind Drill)
                </p>
              )}

              {/* Smooth Live Execution Progress Bar */}
              <div className="w-48 h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                <div
                  data-testid="drill-progress-bar"
                  className="h-full rounded-full bg-[var(--color-optimal)] transition-[width] duration-75"
                  style={{ width: `${Math.round((drillProgress?.progressRatio ?? 0) * 100)}%` }}
                />
              </div>
            </div>

            {/* Clean Centered 3D Cube */}
            <div className="py-1 flex flex-col items-center">
              <Cube3D
                facelets={cubeFacelets}
                lastMove={lastCubeMove}
                size={205}
                topFace={liveGyroInTraining ? 'U' : 'D'}
                straightFront={gyroStraightFront}
                followLiveGyro={liveGyroInTraining}
              />
            </div>

            {/* Hero Pure-Execution Readout (Acubemy Timer Style) */}
            <div className="flex flex-col items-center gap-1 text-center">
              <div className="flex items-center justify-center gap-2">
                <span
                  data-testid="drill-last-feedback"
                  className={`font-mono-tabular text-4xl sm:text-5xl font-semibold tracking-tight leading-none ${
                    !lastDrillFeedback
                      ? 'text-[var(--color-muted-foreground)]/45'
                      : lastDrillIsBest
                        ? 'text-[var(--color-optimal)]'
                        : 'text-[var(--color-foreground)]'
                  }`}
                >
                  {lastDrillFeedback ? formatSec(lastDrillFeedback.executionMs) : '0.00s'}
                </span>
                {lastDrillIsBest && (
                  <span className="rounded-md bg-[var(--color-accent)]/20 border border-[var(--color-accent)]/40 px-1.5 py-0.5 font-mono-tabular text-[11px] font-bold text-[var(--color-accent)]">
                    PB
                  </span>
                )}
              </div>
              <p className="font-mono-tabular text-xs text-[var(--color-muted-foreground)]">
                {lastDrillFeedback
                  ? `Lượt #${lastDrillFeedback.repNumber} · ${lastDrillFeedback.tps.toFixed(1)} TPS · ${lastDrillFeedback.actualStm} STM`
                  : `${item.selectedStm} STM · Xoay đúng công thức bất cứ lúc nào để tự ghi giờ`}
              </p>
            </div>

            {/* Single Unified Horizontal Controls Row */}
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={toggleHint}
                className="min-h-10 px-3.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-border-strong)] text-xs font-medium text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                {showHint ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                <span>
                  {showHint
                    ? hintGesture
                      ? `Ẩn công thức (${hintGesture})`
                      : 'Ẩn công thức'
                    : hintGesture
                      ? `Hiện công thức (${hintGesture})`
                      : 'Hiện công thức'}
                </span>
              </button>

              <button
                type="button"
                onClick={repeatCase}
                className="min-h-10 px-3.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-border-strong)] text-xs font-medium text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{repeatGesture ? `Reset nhịp (${repeatGesture})` : 'Reset nhịp'}</span>
              </button>

              {deck.length > 1 && (
                <button
                  type="button"
                  onClick={nextCase}
                  className="min-h-10 px-3.5 rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:border-[var(--color-accent)] text-xs font-semibold text-[var(--color-foreground)] hover:text-[var(--color-accent)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <SkipForward className="h-3.5 w-3.5 text-[var(--color-accent)]" />
                  <span>
                    {nextGesture ? `Qua công thức khác (${nextGesture})` : 'Qua công thức khác'}
                  </span>
                </button>
              )}
            </div>

            {(isMockUrl || isMockCube) && (
              <div className="w-full max-w-xl rounded-xl border border-dashed border-[var(--color-ble)]/50 bg-[var(--color-ble)]/5 p-2 flex flex-wrap items-center justify-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1 font-mono-tabular text-[var(--color-ble)]">
                  <FlaskConical className="h-3.5 w-3.5" />
                  <span>Mock Drill:</span>
                </span>
                <button
                  type="button"
                  onClick={() => void handleMockTraining('drillRep')}
                  className="min-h-9 px-3 rounded-lg bg-[var(--color-optimal)]/15 border border-[var(--color-optimal)]/40 text-[var(--color-optimal)] font-medium cursor-pointer"
                >
                  Drill 1 Rep
                </button>
                <button
                  type="button"
                  onClick={() => void handleMockTraining('wrong')}
                  className="min-h-9 px-2.5 rounded-lg bg-[var(--color-warning)]/15 border border-[var(--color-warning)]/40 text-[var(--color-warning)] cursor-pointer"
                >
                  Wrong Move
                </button>
              </div>
            )}
          </div>

          {/* Right Cohesive Acubemy Slate Panel: Integrated Recognition Diagram + Live Drill Stats & Reps */}
          <aside
            data-testid="drill-history-panel"
            aria-label="Danh sách các lần Drill"
            className="rounded-2xl border border-[var(--color-card-slate-border)] bg-[var(--color-card-slate)] p-4 shadow-[var(--shadow-card)] flex flex-col gap-3.5"
          >
            {/* Integrated Case Diagram + Header */}
            <div
              data-testid="training-case-preview"
              className="flex items-center gap-3 pb-3 border-b border-white/[0.06]"
            >
              <div className="h-16 w-16 shrink-0 rounded-xl border border-white/[0.06] bg-[#121518] flex items-center justify-center p-1.5">
                <div className="h-[52px] w-[52px] [&>svg]:h-full [&>svg]:w-full flex items-center justify-center">
                  <CaseSvgPreview
                    setup={execPreviewSetup}
                    size={54}
                    subset={item.directionalCase.subset}
                    direction={item.direction}
                    cameraSlot={item.directionalCase.previewCamera}
                  />
                </div>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
                    Lịch sử Drill
                  </span>
                  <span className="rounded bg-[var(--color-accent)]/18 px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-[var(--color-accent)]">
                    {dirLabel}
                  </span>
                </div>
                <p className="mt-0.5 font-mono-tabular text-sm font-semibold text-[var(--color-foreground)] truncate">
                  {item.directionalCase.name}
                </p>
                <p className="text-[11px] text-[var(--color-muted-foreground)] truncate">
                  {item.directionalCase.group} · {item.selectedStm} STM
                </p>
              </div>

              {currentCaseReps.length > 0 && (
                <button
                  type="button"
                  onClick={() => clearDrillReps(item.directionalId)}
                  aria-label="Xóa danh sách lần drill"
                  title="Làm mới danh sách"
                  className="min-h-9 px-2 rounded-lg text-[11px] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] hover:bg-[#121518] inline-flex items-center gap-1 cursor-pointer transition-colors shrink-0"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Xóa</span>
                </button>
              )}
            </div>

            {/* Pure Execution Summary Tiles (Mean / Best / Ao5) */}
            <div className="grid grid-cols-3 gap-2 font-mono-tabular">
              <div className="rounded-xl border border-white/[0.05] bg-[#121518] p-2.5 text-center">
                <p className="text-[10px] uppercase text-[var(--color-muted-foreground)]">TB</p>
                <p
                  data-testid="drill-mean-time"
                  className="mt-0.5 text-sm font-bold text-[var(--color-accent)]"
                >
                  {drillSummary.meanMs !== null ? formatSec(drillSummary.meanMs) : '—'}
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.05] bg-[#121518] p-2.5 text-center">
                <p className="text-[10px] uppercase text-[var(--color-muted-foreground)]">Tốt nhất</p>
                <p
                  data-testid="drill-best-time"
                  className="mt-0.5 text-sm font-bold text-[var(--color-optimal)]"
                >
                  {drillSummary.bestMs !== null ? formatSec(drillSummary.bestMs) : '—'}
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.05] bg-[#121518] p-2.5 text-center">
                <p className="text-[10px] uppercase text-[var(--color-muted-foreground)]">Ao5</p>
                <p className="mt-0.5 text-sm font-bold text-[var(--color-foreground)]">
                  {drillSummary.ao5Ms !== null ? formatSec(drillSummary.ao5Ms) : '—'}
                </p>
              </div>
            </div>

            {drillSummary.count > 0 && (
              <div className="flex items-center justify-between px-1 font-mono-tabular text-[11px] text-[var(--color-muted-foreground)]">
                <span>
                  TB tốc độ:{' '}
                  <strong className="text-[var(--color-foreground)]">
                    {drillSummary.avgTps?.toFixed(1)} TPS
                  </strong>
                </span>
                {drillSummary.ao12Ms !== null ? (
                  <span>
                    Ao12:{' '}
                    <strong className="text-[var(--color-foreground)]">
                      {formatSec(drillSummary.ao12Ms)}
                    </strong>
                  </span>
                ) : (
                  <span>{drillSummary.count} lượt</span>
                )}
              </div>
            )}

            {/* Pure Execution Rep List (Newest on top, scrollable) */}
            {currentCaseReps.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--color-border)] bg-[#121518]/70 p-4 text-center">
                <p className="text-xs text-[var(--color-muted-foreground)] leading-relaxed">
                  Không cần scramble — xoay công thức liên tục 5, 10 hay 50 lần. Thời gian xoay thuần &amp; <strong>TPS</strong> sẽ tự ghi lại tại đây.
                </p>
              </div>
            ) : (
              <div className="max-h-[260px] lg:max-h-[380px] overflow-y-auto divide-y divide-white/[0.05] rounded-xl border border-white/[0.06] bg-[#121518]">
                {[...currentCaseReps].reverse().map((rep) => {
                  const execMs = rep.executionMs > 0 ? rep.executionMs : rep.totalMs;
                  const isBest = drillSummary.bestMs === execMs && currentCaseReps.length > 1;
                  return (
                    <div
                      key={rep.id}
                      data-testid={`drill-rep-row-${rep.repNumber}`}
                      className="px-3 py-2 flex items-center justify-between gap-2 font-mono-tabular text-xs"
                    >
                      <span className="text-[var(--color-muted-foreground)] w-8">
                        #{rep.repNumber}
                      </span>
                      <span
                        className={`font-semibold ${
                          isBest ? 'text-[var(--color-optimal)]' : 'text-[var(--color-foreground)]'
                        }`}
                      >
                        {formatSec(execMs)}
                      </span>
                      <span className="text-[11px] text-[var(--color-muted-foreground)] ml-auto">
                        {rep.tps.toFixed(1)} TPS
                      </span>
                      <Check className="h-3.5 w-3.5 text-[var(--color-optimal)] shrink-0" />
                    </div>
                  );
                })}
              </div>
            )}
          </aside>

          {/* Full-width centered Gesture HUD on clean single line */}
          <div className="lg:col-span-2 flex justify-center">
            <GestureHud context={isBlind ? 'training-drill' : 'training-learn'} />
          </div>
        </div>
      ) : (
        /* ====================================================================
           MODE B: RANDOM / LOOP RECOGNITION + FSRS TRAINING
           ==================================================================== */
        <div className="w-full flex-1 flex flex-col items-center gap-4 min-w-0">
          {/* Floating Setup Scramble (no heavy container — clean like Playground!) */}
          {repState.phase === 'setup' ? (
            <div
              data-testid="setup-guide"
              className="w-full flex flex-col items-center gap-2 pt-1 text-center"
            >
              {repState.setup.recoveryMoves.length > 0 && (
                <div className="scramble-banner-enter flex flex-wrap items-center justify-center gap-1.5 font-mono-tabular text-base">
                  {repState.setup.recoveryMoves.map((m, i) => (
                    <span
                      key={`rec-${i}-${m}`}
                      className="px-2.5 py-1 rounded-md bg-[var(--color-warning)]/20 border border-[var(--color-warning)] text-[var(--color-warning)] font-bold"
                    >
                      {m}
                    </span>
                  ))}
                </div>
              )}

              <ScrambleTokenSequence
                tracker={repState.setup.tracker}
                interactive
                wcaNotation={settings.wcaNotation}
                variant="training"
                dimmed={repState.setup.recoveryMoves.length > 0}
                testId="training-setup-sequence"
              />

              <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-[var(--color-muted-foreground)]">
                <span className="font-mono-tabular">Vàng trên (U) · Xanh lá trước (F)</span>
                {repState.scramblePoolSize > 1 && repState.setup.recoveryMoves.length === 0 && (
                  <button
                    type="button"
                    onClick={cycleScramble}
                    title="Đổi sang scramble khác cùng công thức"
                    className="inline-flex items-center gap-1 hover:text-[var(--color-foreground)] cursor-pointer font-mono-tabular"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>
                      #{repState.scrambleIndex + 1}/{repState.scramblePoolSize}
                    </span>
                  </button>
                )}
                {repState.setup.recoveryMoves.length >= 4 && (
                  <button
                    type="button"
                    onClick={() => {
                      void resetCubeState();
                      repeatCase();
                    }}
                    className="text-[var(--color-warning)] hover:underline cursor-pointer"
                  >
                    Reset setup
                  </button>
                )}
                <button
                  type="button"
                  onClick={skipSetup}
                  className="text-[var(--color-accent)] hover:underline cursor-pointer"
                >
                  Đã setup xong
                </button>
              </div>
            </div>
          ) : repState.phase === 'ready' ? (
            <p className="pt-2 text-sm font-medium text-[var(--color-optimal)]">
              {isBlind
                ? 'Nhìn trực tiếp GAN i4 và xoay ngay!'
                : 'Sẵn sàng — bắt đầu xoay công thức!'}
            </p>
          ) : null}

          {/* 3D Cube + Acubemy Recognition Case Card */}
          <div className="w-full py-1 flex flex-col sm:flex-row items-center justify-center gap-3.5 sm:gap-7">
            <div className="flex flex-col items-center shrink-0">
              <Cube3D
                facelets={cubeFacelets}
                lastMove={lastCubeMove}
                size={208}
                topFace={liveGyroInTraining ? 'U' : 'D'}
                straightFront={gyroStraightFront}
                followLiveGyro={liveGyroInTraining}
                dimmed={maskRecognitionPreview}
              />
            </div>

            <div
              data-testid="training-case-preview"
              className="w-full max-w-xl sm:w-[176px] shrink-0 rounded-2xl border border-[var(--color-card-slate-border)] bg-[var(--color-card-slate)] p-2.5 sm:p-3.5 shadow-[var(--shadow-card)] flex flex-row sm:flex-col items-center gap-3 sm:gap-2.5"
            >
              {maskRecognitionPreview ? (
                <button
                  type="button"
                  onClick={toggleHint}
                  data-testid="training-case-preview-reveal"
                  aria-label="Hiện hình thế nhận diện"
                  className="h-[64px] w-[64px] sm:h-[112px] sm:w-full shrink-0 rounded-xl border border-dashed border-[var(--color-border-strong)] bg-[#121518] hover:border-[var(--color-accent)]/70 flex flex-col items-center justify-center gap-1 text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer transition-colors"
                >
                  <Eye className="h-4 w-4 sm:h-5 sm:w-5" />
                  <span className="text-[10px] font-medium">Xem thế</span>
                </button>
              ) : (
                <div className="h-[64px] w-[64px] sm:h-[112px] sm:w-full shrink-0 rounded-xl border border-white/[0.05] bg-[#121518] flex items-center justify-center p-1.5 sm:p-2">
                  <div className="h-[52px] w-[52px] sm:h-[96px] sm:w-[96px] [&>svg]:h-full [&>svg]:w-full flex items-center justify-center">
                    <CaseSvgPreview
                      setup={execPreviewSetup}
                      size={96}
                      subset={item.directionalCase.subset}
                      direction={item.direction}
                      cameraSlot={item.directionalCase.previewCamera}
                    />
                  </div>
                </div>
              )}

              <div className="min-w-0 flex-1 sm:flex-none sm:w-full flex flex-col sm:items-center sm:text-center gap-0.5">
                <div className="flex items-center gap-1.5 sm:justify-center">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
                    Thế nhận diện
                  </span>
                  <span className="rounded bg-[var(--color-accent)]/18 px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-[var(--color-accent)]">
                    {dirLabel}
                  </span>
                </div>
                <p className="font-mono-tabular text-sm font-semibold text-[var(--color-foreground)] truncate sm:max-w-full">
                  {item.directionalCase.name}
                </p>
                <p className="text-[11px] text-[var(--color-muted-foreground)] truncate sm:max-w-full">
                  {item.directionalCase.group}
                </p>
              </div>
            </div>
          </div>

          {/* Inline Trigger Hint (only rendered when hint/fade is visible — never duplicates controls!) */}
          {repState.phase !== 'result' && (showHint || fadeHintUnlocked) && (
            <div className="w-full max-w-xl flex flex-col items-center">
              {showHint ? (
                <div className="w-full rounded-xl border border-[var(--color-card-slate-border)] bg-[var(--color-card-slate)] px-4 py-3 flex items-center justify-between gap-3 shadow-[var(--shadow-card)]">
                  <p className="flex-1 text-center font-mono-tabular text-base sm:text-lg font-medium text-[var(--color-foreground)] leading-relaxed">
                    {formatAlgString(item.selectedTriggers, settings.wcaNotation)}
                  </p>
                  <button
                    type="button"
                    onClick={toggleHint}
                    aria-label="Ẩn công thức"
                    title="Ẩn công thức"
                    className="min-h-9 min-w-9 inline-flex items-center justify-center rounded-lg text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] hover:bg-[#121518] cursor-pointer shrink-0"
                  >
                    <EyeOff className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <div className="inline-flex items-center gap-2 rounded-full border border-[var(--color-warning)]/35 bg-[var(--color-warning)]/10 px-3.5 py-1.5">
                  <span className="font-mono-tabular text-sm text-[var(--color-warning)]">
                    {formatAlgString(item.selectedTriggers.split(')')[0] ?? '', settings.wcaNotation)}) ...
                  </span>
                  <button
                    type="button"
                    onClick={toggleHint}
                    className="text-xs font-medium text-[var(--color-foreground)] underline cursor-pointer"
                  >
                    Hiện hết
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Compact Result Card (Random / Loop modes) */}
          {repState.phase === 'result' && repState.result && lastOutcome && (
            <div
              data-testid="rep-result-card"
              className="w-full max-w-xl rounded-2xl border border-[var(--color-card-slate-border)] bg-[var(--color-card-slate)] p-4 sm:p-5 space-y-3 shadow-[var(--shadow-card)]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                  {repState.result.matchedSavedAlg ? (
                    <CheckCircle2 className="h-4 w-4 text-[var(--color-optimal)]" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-[var(--color-destructive)]" />
                  )}
                  <span>{RATING_LABELS[lastOutcome.rating]}</span>
                </span>
                <span className="rounded-full bg-[var(--color-surface-elevated)] px-2.5 py-0.5 font-mono-tabular text-xs text-[var(--color-accent)]">
                  Ôn lại sau: {lastOutcome.nextIntervalLabel}
                </span>
              </div>

              {(lastOutcome.promotedTo || lastOutcome.clearedHabitFlag) && (
                <p className="text-xs font-medium text-[var(--color-optimal)]">
                  {lastOutcome.clearedHabitFlag
                    ? 'Đã xử lý xong lỗi quán tính!'
                    : `Thăng hạng lên bậc ${lastOutcome.promotedTo?.toUpperCase()}.`}
                </p>
              )}

              <div
                data-testid="rep-result-alg"
                className="rounded-xl border border-white/[0.06] bg-[#121518] px-3 py-2 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
                    {repState.result.matchedSavedAlg ? 'Công thức đã lưu' : 'Công thức chuẩn cần dùng'}
                  </p>
                  <p className="font-mono-tabular text-xs sm:text-sm font-medium text-[var(--color-foreground)] break-words">
                    {formatAlgString(item.selectedTriggers, settings.wcaNotation)}
                  </p>
                </div>
                <span className="shrink-0 rounded-md bg-[var(--color-surface-elevated)] px-2 py-0.5 font-mono-tabular text-[11px] font-semibold text-[var(--color-muted-foreground)]">
                  {item.selectedStm} STM
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center font-mono-tabular">
                <div className="rounded-xl bg-[var(--color-background)] p-2">
                  <p className="text-[10px] uppercase text-[var(--color-muted-foreground)]">Nhận diện</p>
                  <p className="text-sm font-semibold">{formatSec(repState.result.recognitionMs)}</p>
                </div>
                <div className="rounded-xl bg-[var(--color-background)] p-2">
                  <p className="text-[10px] uppercase text-[var(--color-muted-foreground)]">Thực thi</p>
                  <p className="text-sm font-semibold">{formatSec(repState.result.executionMs)}</p>
                </div>
                <div className="rounded-xl bg-[var(--color-background)] p-2">
                  <p className="text-[10px] uppercase text-[var(--color-muted-foreground)]">STM</p>
                  <p className="text-sm font-semibold">{repState.result.actualStm}</p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => void overrideRating(1)}
                  className="min-h-11 rounded-xl border border-[var(--color-destructive)]/40 bg-[var(--color-destructive)]/10 text-xs font-medium text-[#FCA5A5] cursor-pointer"
                >
                  {againGesture ? `${againGesture} · Ôn lại` : 'Ôn lại'}
                </button>
                <button
                  type="button"
                  onClick={() => void overrideRating(4)}
                  className="min-h-11 rounded-xl border border-[var(--color-optimal)]/40 bg-[var(--color-optimal)]/10 text-xs font-medium text-[#86EFAC] cursor-pointer"
                >
                  {easyGesture ? `${easyGesture} · Dễ` : 'Dễ'}
                </button>
                <button
                  type="button"
                  onClick={repeatCase}
                  className="min-h-11 rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] text-xs font-medium inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{repeatGesture ? `${repeatGesture} · Lặp` : 'Lặp'}</span>
                </button>
                <button
                  type="button"
                  onClick={nextCase}
                  className="min-h-11 rounded-xl bg-[var(--color-accent)] text-[var(--color-on-accent)] text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                  <span>{nextGesture ? `${nextGesture} · Tiếp` : 'Tiếp'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Single Unified Horizontal Controls Row (no stacked orphan buttons!) */}
          {repState.phase !== 'result' && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {!showHint && (
                <button
                  type="button"
                  onClick={toggleHint}
                  className="min-h-10 px-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-border-strong)] text-xs font-medium text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>{hintGesture ? `Hiện gợi ý (${hintGesture})` : 'Hiện gợi ý'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={repeatCase}
                className="min-h-10 px-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-border-strong)] text-xs font-medium text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{repeatGesture ? `Làm lại (${repeatGesture})` : 'Làm lại'}</span>
              </button>

              {deck.length > 1 && (
                <button
                  type="button"
                  onClick={nextCase}
                  className="min-h-10 px-4 rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:border-[var(--color-accent)] text-xs font-semibold text-[var(--color-foreground)] hover:text-[var(--color-accent)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <SkipForward className="h-3.5 w-3.5 text-[var(--color-accent)]" />
                  <span>{nextGesture ? `Case tiếp (${nextGesture})` : 'Case tiếp'}</span>
                </button>
              )}
            </div>
          )}

          <GestureHud context={isBlind ? 'training-drill' : 'training-learn'} />

          {(isMockUrl || isMockCube) && (
            <div className="w-full max-w-xl rounded-xl border border-dashed border-[var(--color-ble)]/50 bg-[var(--color-ble)]/5 p-2 flex flex-wrap items-center justify-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1 font-mono-tabular text-[var(--color-ble)]">
                <FlaskConical className="h-3.5 w-3.5" />
                <span>Mock:</span>
              </span>
              <button
                type="button"
                onClick={() => void handleMockTraining('setup')}
                className="min-h-9 px-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] cursor-pointer"
              >
                Auto Setup
              </button>
              <button
                type="button"
                onClick={() => void handleMockTraining('wrong')}
                className="min-h-9 px-2.5 rounded-lg bg-[var(--color-warning)]/15 border border-[var(--color-warning)]/40 text-[var(--color-warning)] cursor-pointer"
              >
                Wrong Turn
              </button>
              <button
                type="button"
                onClick={() => void handleMockTraining('solve')}
                className="min-h-9 px-2.5 rounded-lg bg-[var(--color-optimal)]/15 border border-[var(--color-optimal)]/40 text-[var(--color-optimal)] cursor-pointer"
              >
                Perfect Rep
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
