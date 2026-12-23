import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Bluetooth,
  Check,
  ChevronDown,
  ChevronUp,
  Eraser,
  EyeOff,
  FlaskConical,
  Plus,
  Settings2,
  Trash2,
} from 'lucide-react';
import {
  Cube3D,
  SOLVED_FACELETS,
  applyAlg,
  formatAlg,
  getCfopScramblePresetMeta,
  invertAlg,
  type CfopScramblePreset,
} from '../../modules/cube-engine';
import {
  loadAllSubsets,
  resolveDirectionalCase,
  type CatalogCase,
} from '../../modules/alg-catalog';
import { type PostSolveSuggestion } from '../../modules/cfop-analyzer';
import { buildTrainingDeck } from '../../modules/srs-training';
import { MockGanCubeClient } from '../../modules/gan-ble';
import { toggleStarDirection, type SolveDetailRecord, type SolvePenalty } from '../../modules/storage-backup';
import { CubeConnectionPill } from '../../components/CubeConnectionPill';
import { Plus2Badge } from '../../components/Plus2Badge';
import { ScrambleTokenSequence } from '../../components/ScrambleTokenSequence';
import { useAppStore } from '../../stores/useAppStore';
import { useTrainingStore } from '../training/useTrainingStore';
import { playInspectionWarning, playReadyBeep } from './audio';
import { AverageStatsModal } from './AverageStatsModal';
import { CfopPhaseBar } from './CfopPhaseBar';
import { FlatScrambleNet } from './FlatScrambleNet';
import { HabitBanner } from './HabitBanner';
import { InspectionOverlay } from './InspectionOverlay';
import { ScrambleHeaderBar } from './ScrambleHeaderBar';
import { SolveAnalysisDrawer } from './SolveAnalysisDrawer';
import { SolveSidebarList } from './SolveSidebarList';
import { SolvingOverlay } from './SolvingOverlay';
import { StatsPanel } from './StatsPanel';
import {
  computeAggregateCfopBreakdown,
  computeSessionStats,
  formatTimeMs,
  getEffectiveTimeMs,
  type StatKey,
  type StatKind,
} from './stats';

export function PlaygroundPage() {
  const {
    settings,
    db,
    coreCases,
    connectionStatus,
    client,
    isMockCube,
    facelets,
    lastCubeMove,
    gyroStraightFront,
    sessions,
    activeSessionId,
    solves,
    incognitoDetails,
    scramble,
    scrambleHistoryIdx,
    scrambleFrontierIdx,
    scrambleTracker,
    scrambleCompleted,
    timerPhase,
    activeTimerTrigger,
    manualHoldReady,
    timerStartHostMs,
    elapsedMs,
    inspectionElapsedSec,
    inspectionPenalty,
    lastSolveDetail,
    postSolveSuggestions,
    selectedSolveId,
    selectedSolveDetail,
    connectSmartCube,
    nextScramble,
    prevScramble,
    setScramble,
    setSessionScramblePreset,
    finishHandScramble,
    setTimerPhase,
    setManualHoldReady,
    startTimerNow,
    stopTimerNow,
    abortActiveSolve,
    setInspectionProgress,
    setSessionsSheetOpen,
    selectSession,
    clearSessionSolves,
    setSessionIncognito,
    toggleSolvePenalty,
    removeSolve,
    openSolveDetail,
    openAlgorithmCase,
    starFlaggedCase,
    dismissTopSuggestion,
    clearSuggestions,
    registerGestureListener,
    registerBackHandler,
    showToast,
    setRoute,
  } = useAppStore(
    useShallow((s) => ({
      settings: s.settings,
      db: s.db,
      coreCases: s.coreCases,
      connectionStatus: s.connectionStatus,
      client: s.client,
      isMockCube: s.isMockCube,
      facelets: s.facelets,
      lastCubeMove: s.lastCubeMove,
      gyroStraightFront: s.gyroStraightFront,
      sessions: s.sessions,
      activeSessionId: s.activeSessionId,
      solves: s.solves,
      incognitoDetails: s.incognitoDetails,
      scramble: s.scramble,
      scrambleHistoryIdx: s.scrambleHistoryIdx,
      scrambleFrontierIdx: s.scrambleFrontierIdx,
      scrambleTracker: s.scrambleTracker,
      scrambleCompleted: s.scrambleCompleted,
      timerPhase: s.timerPhase,
      activeTimerTrigger: s.activeTimerTrigger,
      manualHoldReady: s.manualHoldReady,
      timerStartHostMs: s.timerStartHostMs,
      elapsedMs: s.elapsedMs,
      inspectionElapsedSec: s.inspectionElapsedSec,
      inspectionPenalty: s.inspectionPenalty,
      lastSolveDetail: s.lastSolveDetail,
      postSolveSuggestions: s.postSolveSuggestions,
      selectedSolveId: s.selectedSolveId,
      selectedSolveDetail: s.selectedSolveDetail,
      connectSmartCube: s.connectSmartCube,
      nextScramble: s.nextScramble,
      prevScramble: s.prevScramble,
      setScramble: s.setScramble,
      setSessionScramblePreset: s.setSessionScramblePreset,
      finishHandScramble: s.finishHandScramble,
      setTimerPhase: s.setTimerPhase,
      setManualHoldReady: s.setManualHoldReady,
      startTimerNow: s.startTimerNow,
      stopTimerNow: s.stopTimerNow,
      abortActiveSolve: s.abortActiveSolve,
      setInspectionProgress: s.setInspectionProgress,
      setSessionsSheetOpen: s.setSessionsSheetOpen,
      selectSession: s.selectSession,
      clearSessionSolves: s.clearSessionSolves,
      setSessionIncognito: s.setSessionIncognito,
      toggleSolvePenalty: s.toggleSolvePenalty,
      removeSolve: s.removeSolve,
      openSolveDetail: s.openSolveDetail,
      openAlgorithmCase: s.openAlgorithmCase,
      starFlaggedCase: s.starFlaggedCase,
      dismissTopSuggestion: s.dismissTopSuggestion,
      clearSuggestions: s.clearSuggestions,
      registerGestureListener: s.registerGestureListener,
      registerBackHandler: s.registerBackHandler,
      showToast: s.showToast,
      setRoute: s.setRoute,
    })),
  );
  const startDirectDeck = useTrainingStore((s) => s.startDirectDeck);

  const [sessionMenuOpen, setSessionMenuOpen] = useState(false);
  const [desktopSessionOpen, setDesktopSessionOpen] = useState(false);
  const [confirmClearSession, setConfirmClearSession] = useState(false);
  const [scramblePresetOpen, setScramblePresetOpen] = useState(false);
  const [switchingPreset, setSwitchingPreset] = useState(false);
  const [selectedAvgModal, setSelectedAvgModal] = useState<{
    key: StatKey;
    kind: StatKind;
  } | null>(null);
  const [hydratedLatestDetail, setHydratedLatestDetail] = useState<SolveDetailRecord | null>(null);
  const [holdingFromInspection, setHoldingFromInspection] = useState(false);
  const [holdingForInspection, setHoldingForInspection] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setIsDesktop(window.innerWidth >= 1024);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const sessionMenuRef = useRef<HTMLDivElement | null>(null);
  const desktopSessionRef = useRef<HTMLDivElement | null>(null);
  const scramblePresetRef = useRef<HTMLDivElement | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const isHoldingRef = useRef(false);
  const holdReadyRef = useRef(false);
  const holdTargetRef = useRef<'solve' | 'inspection'>('solve');
  const preHoldPhaseRef = useRef<'idle' | 'ready' | 'inspection' | 'finished'>('idle');
  const inspectionStartMsRef = useRef<number | null>(null);
  const inspectionWarnedRef = useRef<{ eight: boolean; twelve: boolean }>({
    eight: false,
    twelve: false,
  });

  const isMockUrl =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('mockCube') === '1';

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId),
    [sessions, activeSessionId],
  );
  const isIncognitoSession = Boolean(activeSession?.incognito);
  const isHandScramble = activeSession?.scrambleType === 'hand';
  const isRegularMode = settings.cubeMode === 'regular';
  const followLiveGyro = settings.gyroEnabled && settings.showGyroInPlayground;

  const activeScramblePreset: CfopScramblePreset = activeSession?.scramblePreset ?? 'wca';
  const activePresetMeta = getCfopScramblePresetMeta(activeScramblePreset);
  const scramblePresetPillLabel =
    activeSession?.scrambleType === 'hand'
      ? 'Hand'
      : activeSession?.scrambleType === 'custom'
        ? 'Custom'
        : activePresetMeta.shortLabel;

  // Close session & scramble preset dropdowns on outside click or Escape
  useEffect(() => {
    if (!sessionMenuOpen && !desktopSessionOpen && !scramblePresetOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (sessionMenuRef.current && !sessionMenuRef.current.contains(e.target as Node)) {
        setSessionMenuOpen(false);
      }
      if (desktopSessionRef.current && !desktopSessionRef.current.contains(e.target as Node)) {
        setDesktopSessionOpen(false);
      }
      if (scramblePresetRef.current && !scramblePresetRef.current.contains(e.target as Node)) {
        setScramblePresetOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSessionMenuOpen(false);
        setDesktopSessionOpen(false);
        setScramblePresetOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [sessionMenuOpen, desktopSessionOpen, scramblePresetOpen]);

  // WCA Inspection count-up timer (0..15s normal, 15..17s +2, >17s DNF)
  // Stays alive without resetting while the user holds Spacebar/touch inside inspection!
  const isInInspectionFlow =
    timerPhase === 'inspection' ||
    (holdingFromInspection && (timerPhase === 'holding' || (timerPhase === 'ready' && manualHoldReady)));

  useEffect(() => {
    if (!isInInspectionFlow) {
      inspectionStartMsRef.current = null;
      inspectionWarnedRef.current = { eight: false, twelve: false };
      if (holdingFromInspection) {
        setHoldingFromInspection(false);
      }
      return;
    }
    if (inspectionStartMsRef.current === null) {
      inspectionStartMsRef.current = performance.now();
    }
    const startMs = inspectionStartMsRef.current;
    const id = window.setInterval(() => {
      const elapsedSec = Math.floor((performance.now() - startMs) / 1000);
      let penalty: SolvePenalty = 'none';
      if (elapsedSec >= 17) penalty = 'dnf';
      else if (elapsedSec >= 15) penalty = '+2';
      setInspectionProgress(elapsedSec, penalty);

      const audioOk = settings.soundEnabled && settings.inspectionSounds;
      if (elapsedSec >= 8 && !inspectionWarnedRef.current.eight) {
        inspectionWarnedRef.current.eight = true;
        playInspectionWarning(audioOk, 8);
      }
      if (elapsedSec >= 12 && !inspectionWarnedRef.current.twelve) {
        inspectionWarnedRef.current.twelve = true;
        playInspectionWarning(audioOk, 12);
      }
    }, 150);

    return () => window.clearInterval(id);
  }, [
    isInInspectionFlow,
    holdingFromInspection,
    settings.soundEnabled,
    settings.inspectionSounds,
    setInspectionProgress,
  ]);

  const canManuallyStopSolving =
    activeTimerTrigger === 'manual' || connectionStatus !== 'connected' || isRegularMode;

  const beginHold = useCallback(() => {
    const live = useAppStore.getState();
    const livePhase = live.timerPhase;
    const liveManualStopAllowed =
      live.activeTimerTrigger === 'manual' ||
      live.connectionStatus !== 'connected' ||
      live.settings.cubeMode === 'regular';

    if (livePhase === 'solving') {
      // Only stop on Spacebar/Touch when the solve was started by holding (or without smart cube auto-stop)
      if (liveManualStopAllowed) {
        void stopTimerNow(false);
      }
      return;
    }
    if (isHoldingRef.current || livePhase === 'holding') return;

    const liveSess = live.sessions.find((s) => s.id === live.activeSessionId);
    const useInspection = liveSess?.inspectionEnabled ?? live.settings.inspectionEnabled;
    const willEnterInspection =
      useInspection && livePhase !== 'inspection' && livePhase !== 'ready';

    preHoldPhaseRef.current =
      livePhase === 'ready' || livePhase === 'inspection' || livePhase === 'finished'
        ? livePhase
        : 'idle';
    holdTargetRef.current = willEnterInspection ? 'inspection' : 'solve';
    setHoldingForInspection(willEnterInspection);
    if (livePhase === 'inspection') {
      setHoldingFromInspection(true);
    }
    isHoldingRef.current = true;
    holdReadyRef.current = false;
    setManualHoldReady(false);
    setTimerPhase('holding');
    holdTimerRef.current = window.setTimeout(() => {
      holdReadyRef.current = true;
      setManualHoldReady(true);
      setTimerPhase('ready');
      playReadyBeep(useAppStore.getState().settings.soundEnabled);
    }, live.settings.timerHoldMs);
  }, [stopTimerNow, setManualHoldReady, setTimerPhase]);

  const releaseHold = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (!isHoldingRef.current) return;
    isHoldingRef.current = false;

    const target = holdTargetRef.current;
    holdTargetRef.current = 'solve';

    if (holdReadyRef.current) {
      holdReadyRef.current = false;
      setHoldingFromInspection(false);
      setHoldingForInspection(false);
      setManualHoldReady(false);
      if (target === 'inspection') {
        setInspectionProgress(0, 'none');
        setTimerPhase('inspection');
      } else {
        startTimerNow(false);
      }
    } else {
      setHoldingFromInspection(false);
      setHoldingForInspection(false);
      setManualHoldReady(false);
      setTimerPhase(preHoldPhaseRef.current);
    }
  }, [startTimerNow, setInspectionProgress, setManualHoldReady, setTimerPhase]);

  const handleStagePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a, input, select, [data-no-timer-hold="true"]')) return;
      beginHold();
    },
    [beginHold],
  );

  // Keyboard Spacebar & ArrowRight/ArrowLeft scramble shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) beginHold();
      } else if (e.code === 'ArrowRight' && timerPhase !== 'solving' && timerPhase !== 'inspection') {
        e.preventDefault();
        void nextScramble();
      } else if (e.code === 'ArrowLeft' && timerPhase !== 'solving' && timerPhase !== 'inspection') {
        e.preventDefault();
        prevScramble();
      } else if (e.code === 'Escape' && (timerPhase === 'solving' || timerPhase === 'inspection')) {
        e.preventDefault();
        void abortActiveSolve('ESC');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        releaseHold();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointerup', releaseHold);
    window.addEventListener('pointercancel', releaseHold);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('pointerup', releaseHold);
      window.removeEventListener('pointercancel', releaseHold);
    };
  }, [beginHold, releaseHold, nextScramble, prevScramble, abortActiveSolve, timerPhase]);

  const displayFacelets = useMemo(() => {
    if (connectionStatus === 'connected') return facelets;
    try {
      return scramble ? applyAlg(SOLVED_FACELETS, scramble) : SOLVED_FACELETS;
    } catch {
      return SOLVED_FACELETS;
    }
  }, [connectionStatus, facelets, scramble]);

  const stats = useMemo(() => computeSessionStats(solves), [solves]);
  const bestSingle = stats[0]?.best ?? null;
  const selectedSolve = useMemo(
    () => solves.find((s) => s.id === selectedSolveId) ?? null,
    [solves, selectedSolveId],
  );

  const latestSolve = solves[0] ?? null;
  const isSolving = timerPhase === 'solving';
  const isInspecting = isInInspectionFlow;
  const isImmersive = isSolving || isInspecting;
  const isScrambleReadyNoInspect =
    !isRegularMode &&
    !manualHoldReady &&
    (timerPhase === 'ready' || (scrambleCompleted && !isHandScramble));
  const isActivelyScrambling =
    !isRegularMode &&
    !isScrambleReadyNoInspect &&
    (scrambleTracker.tokenProgress.some((p) => p > 0) || scrambleTracker.wrongMoves.length > 0);
  // Keep previous smart solve's CFOP breakdown ready for smooth slide-in / slide-out
  // (only visibly expanded right after finishing a smart solve, before scrambling starts)
  const showPostSolveSplit =
    !isRegularMode &&
    (timerPhase === 'finished' || timerPhase === 'idle' || isScrambleReadyNoInspect) &&
    latestSolve !== null &&
    latestSolve.isSmartCube;
  const showFinishedHero =
    !isRegularMode &&
    connectionStatus === 'connected' &&
    timerPhase === 'finished' &&
    latestSolve !== null &&
    !isActivelyScrambling &&
    !isScrambleReadyNoInspect;
  const hideDisconnectedCubeOnHold =
    connectionStatus !== 'connected' &&
    (timerPhase === 'holding' || (timerPhase === 'ready' && manualHoldReady));
  const showCubeInImmersive = !isRegularMode && connectionStatus === 'connected';

  // Hydrate full SolveDetailRecord (Recognition/Execution + F2L Slot 1..4) for latest smart solve
  // even after page reload so the Playground interactive CFOP phase bar tooltip is always rich!
  useEffect(() => {
    if (!latestSolve?.isSmartCube) {
      setHydratedLatestDetail(null);
      return;
    }
    if (lastSolveDetail?.solveId === latestSolve.id) {
      setHydratedLatestDetail(lastSolveDetail);
      return;
    }
    const memDetail = incognitoDetails[latestSolve.id];
    if (memDetail) {
      setHydratedLatestDetail(memDetail);
      return;
    }
    let cancelled = false;
    void db.solveDetails
      .get(latestSolve.id)
      .then((rec) => {
        if (!cancelled) setHydratedLatestDetail(rec ?? null);
      })
      .catch(() => {
        if (!cancelled) setHydratedLatestDetail(null);
      });
    return () => {
      cancelled = true;
    };
  }, [db, latestSolve?.id, latestSolve?.isSmartCube, lastSolveDetail, incognitoDetails]);

  // Keep timer crisp white during Acubemy "You can start!" ready state; turn orange while holding
  // and green ONLY when manual Spacebar/touch hold is armed and ready to release!
  const timerColorClass =
    timerPhase === 'ready' && manualHoldReady
      ? 'text-[var(--color-optimal)]'
      : timerPhase === 'holding'
        ? 'text-[var(--color-accent)]'
        : 'text-[var(--color-foreground)]';

  // Build interactive dual-tone CFOP breakdown for the latest smart solve right on Playground
  const postSolveCfop = useMemo(() => {
    if (!showPostSolveSplit || !latestSolve) return null;
    const effectiveDetail =
      lastSolveDetail?.solveId === latestSolve.id
        ? lastSolveDetail
        : hydratedLatestDetail?.solveId === latestSolve.id
          ? hydratedLatestDetail
          : null;
    const detailMap = new Map<string, SolveDetailRecord>();
    if (effectiveDetail) detailMap.set(latestSolve.id, effectiveDetail);
    return computeAggregateCfopBreakdown([latestSolve], detailMap);
  }, [showPostSolveSplit, latestSolve, lastSolveDetail, hydratedLatestDetail]);

  const handleAcceptSuggestion = useCallback(
    async (suggestion: PostSolveSuggestion) => {
      let baseCase: CatalogCase | undefined = coreCases.find((c) => c.id === suggestion.caseId);
      if (!baseCase) {
        const all = await loadAllSubsets();
        baseCase = all.find((c) => c.id === suggestion.caseId);
      }
      if (!baseCase) {
        const custom = await db.customCases.get(suggestion.caseId);
        if (custom) {
          baseCase = {
            id: custom.id,
            subset: 'CUSTOM',
            group: custom.group,
            name: custom.name,
            mode: custom.mode,
            baseAlg: custom.baseAlg,
            variants: [{ moves: custom.baseAlg, usagePct: null, usageSource: 'custom' }],
            scrambles: custom.scrambles,
          };
        }
      }

      if (!baseCase) {
        clearSuggestions();
        setRoute('training');
        return;
      }

      const [prefs, srsCards] = await Promise.all([
        db.algPreferences.toArray(),
        db.srsCards.toArray(),
      ]);

      const deck = buildTrainingDeck({
        cases: [baseCase],
        prefs,
        srsCards,
        filter: {
          source: 'subset',
          directions: [suggestion.direction],
          limit: 1,
        },
      });

      clearSuggestions();
      if (deck.length > 0) {
        startDirectDeck(deck, suggestion.launchMode, { returnRouteOnExit: 'playground' });
      }
      setRoute('training');
      const dirLabel =
        suggestion.mode === 'angle' ? `${suggestion.direction}°` : suggestion.direction;
      showToast(
        `Đã mở ${suggestion.launchMode === 'learn' ? 'Ôn nhanh' : 'Drill phản xạ'}: ${suggestion.caseName} (${dirLabel})`,
        'optimal',
      );
    },
    [coreCases, db, clearSuggestions, startDirectDeck, setRoute, showToast],
  );

  // Register fixed [L8] back handler for Playground-local modals & menus
  useEffect(() => {
    return registerBackHandler(() => {
      if (selectedAvgModal !== null) {
        setSelectedAvgModal(null);
        return true;
      }
      if (sessionMenuOpen || desktopSessionOpen || scramblePresetOpen) {
        setSessionMenuOpen(false);
        setDesktopSessionOpen(false);
        setScramblePresetOpen(false);
        return true;
      }
      return false;
    });
  }, [
    registerBackHandler,
    selectedAvgModal,
    sessionMenuOpen,
    desktopSessionOpen,
    scramblePresetOpen,
  ]);

  // Hands-free GAN i4 [R4] while a post-solve Suggestion Card is visible -> jump straight into Training!
  useEffect(() => {
    return registerGestureListener((trigger) => {
      const state = useAppStore.getState();
      if (
        state.route === 'playground' &&
        state.timerPhase !== 'solving' &&
        trigger.gesture === 'R4' &&
        state.postSolveSuggestions.length > 0
      ) {
        void handleAcceptSuggestion(state.postSolveSuggestions[0]!);
      }
    });
  }, [registerGestureListener, handleAcceptSuggestion]);

  const handleMockDemo = async (kind: 'scramble' | 'wrong' | 'turnR' | 'solve' | 'forgot' | 'u8') => {
    let mock = client instanceof MockGanCubeClient ? client : null;
    if (!mock) {
      await connectSmartCube(true);
      const nextClient = useAppStore.getState().client;
      mock = nextClient instanceof MockGanCubeClient ? nextClient : null;
    }
    if (!mock) return;

    if (kind === 'scramble') {
      await mock.resetCube();
      const s = useAppStore.getState().scramble;
      if (s) mock.emitAlg(s, { stepMs: 10 });
    } else if (kind === 'wrong') {
      const nextTok = useAppStore.getState().scrambleTracker.tokens[
        useAppStore.getState().scrambleTracker.tokenIdx
      ];
      const wrongFace = nextTok?.base === 'U' ? 'D' : 'U';
      mock.emitQuarterMove(wrongFace, 1, Date.now());
    } else if (kind === 'turnR') {
      mock.emitQuarterMove('R', 1, Date.now());
    } else if (kind === 'solve') {
      // Run a mathematically valid 4-phase CFOP demo solve (Cross + F2L-1..2 + OLL Sune + PLL T-Perm)
      // so Post-Solve CFOP Split Bar, 3D Replay, Reconstruction, and CFOP Insights all populate live!
      const crossMoves = "D R' F D";
      const f2l1Moves = "U R U' R'";
      const f2l2Moves = "U' L' U L";
      const ollMoves = "R U R' U R U2 R'";
      const pllMoves = "R U R' U' R' F R2 U' R' U' R U R' F'";
      const fullSolution = `${crossMoves} ${f2l1Moves} ${f2l2Moves} ${ollMoves} ${pllMoves}`;
      const demoScramble = formatAlg(invertAlg(fullSolution));
      const scrambledState = applyAlg(SOLVED_FACELETS, demoScramble);

      setScramble(demoScramble);
      mock.setFacelets(scrambledState);
      useAppStore.getState().setTimerPhase('ready');

      const baseTs = Date.now();
      mock.emitRawGyro([0, 0, 1, 0], 0);
      mock.emitAlg(crossMoves, { startTimestampMs: baseTs, stepMs: 220 });
      mock.emitRawGyro([0.12, -0.22, 0.96, 0.14], 1500);
      mock.emitAlg(f2l1Moves, { startTimestampMs: baseTs + 1500, stepMs: 170 });
      mock.emitRawGyro([0.14, 0.28, 0.94, -0.12], 2650);
      mock.emitAlg(f2l2Moves, { startTimestampMs: baseTs + 2650, stepMs: 185 });
      mock.emitRawGyro([0.16, -0.06, 0.98, 0.08], 3320);
      mock.emitAlg(ollMoves, { startTimestampMs: baseTs + 3320, stepMs: 140 });
      mock.emitRawGyro([0.1, 0.08, 0.99, -0.04], 4950);
      mock.emitAlg(pllMoves, { startTimestampMs: baseTs + 4950, stepMs: 120 });
      mock.emitRawGyro([0, 0, 1, 0], 6600);
    } else if (kind === 'forgot') {
      // Simulate forgetting a starred PLL case (Jb perm at 0°, falling back to T perm)
      // using a full 4-stage CFOP solve with an inefficient 2-look/excess-move PLL finish!
      const cases = useAppStore.getState().coreCases;
      const pllCase =
        cases.find((c) => c.subset === 'PLL' && /Jb/i.test(c.name)) ??
        cases.find((c) => c.subset === 'PLL' && /T perm/i.test(c.name));
      if (!pllCase) return;

      const resolved = resolveDirectionalCase(pllCase, '0');
      const savedAlg = resolved.variants[0]?.moves ?? "R U R' F' R U R' U' R' F R2 U' R' U'";
      await toggleStarDirection(db, pllCase.id, '0', true);

      const crossMoves = "D R' F D";
      const f2l1Moves = "U R U' R'";
      const f2l2Moves = "U' L' U L";
      const ollMoves = "R U R' U R U2 R'";
      const optimalFull = `${crossMoves} ${f2l1Moves} ${f2l2Moves} ${ollMoves} ${savedAlg}`;
      const demoScramble = formatAlg(invertAlg(optimalFull));
      const scrambledState = applyAlg(SOLVED_FACELETS, demoScramble);

      setScramble(demoScramble);
      mock.setFacelets(scrambledState);
      useAppStore.getState().setTimerPhase('ready');

      // 6x Sexy Move (identity) + savedAlg simulates a slow, two-look / excess-move finish!
      const inefficientPll = `${"R U R' U' ".repeat(6)}${savedAlg}`;
      const baseTs = Date.now();
      mock.emitRawGyro([0, 0, 1, 0], 0);
      mock.emitAlg(crossMoves, { startTimestampMs: baseTs, stepMs: 240 });
      mock.emitRawGyro([0.12, -0.22, 0.96, 0.14], 1400);
      mock.emitAlg(f2l1Moves, { startTimestampMs: baseTs + 1400, stepMs: 200 });
      mock.emitRawGyro([0.14, 0.28, 0.94, -0.12], 2700);
      mock.emitAlg(f2l2Moves, { startTimestampMs: baseTs + 2700, stepMs: 200 });
      mock.emitRawGyro([0.16, -0.06, 0.98, 0.08], 4000);
      mock.emitAlg(ollMoves, { startTimestampMs: baseTs + 4000, stepMs: 180 });
      mock.emitRawGyro([0.1, 0.08, 0.99, -0.04], 5700);
      mock.emitAlg(inefficientPll, { startTimestampMs: baseTs + 5700, stepMs: 110 });
      mock.emitRawGyro([0, 0, 1, 0], 9800);
    } else if (kind === 'u8') {
      if (useAppStore.getState().timerPhase !== 'solving') {
        startTimerNow(true);
      }
      const now = Date.now();
      for (let i = 0; i < 8; i++) {
        mock.emitQuarterMove('U', 1, now + i * 120);
      }
    }
  };

  const handleSelectStat = useCallback(
    (key: StatKey, kind: StatKind) => {
      const row = stats.find((r) => r.key === key);
      if (!row) return;
      const startIdx = kind === 'now' ? row.nowStartIdx : row.bestStartIdx;
      if (startIdx === null) return;

      if (key === 'single') {
        const target = solves[startIdx];
        if (target) {
          void openSolveDetail(target.id);
        }
        return;
      }
      setSelectedAvgModal({ key, kind });
    },
    [stats, solves, openSolveDetail],
  );

  // === FULL-SCREEN IMMERSIVE 15s INSPECTION VIEW (Acubemy Zen Inspection!) ===
  if (isInspecting) {
    return (
      <InspectionOverlay
        timerPhase={timerPhase}
        manualHoldReady={manualHoldReady}
        showCube={showCubeInImmersive}
        displayFacelets={displayFacelets}
        lastCubeMove={lastCubeMove}
        isDesktop={isDesktop}
        topFace={settings.topFace}
        gyroStraightFront={gyroStraightFront}
        followLiveGyro={followLiveGyro}
        inspectionElapsedSec={inspectionElapsedSec}
        inspectionPenalty={inspectionPenalty}
        onBeginHold={beginHold}
        onReleaseHold={releaseHold}
        onAbort={() => void abortActiveSolve('Hủy')}
      />
    );
  }

  // === FULL-SCREEN IMMERSIVE ACTIVE SOLVE VIEW ===
  if (isSolving) {
    return (
      <SolvingOverlay
        showCube={showCubeInImmersive}
        displayFacelets={displayFacelets}
        lastCubeMove={lastCubeMove}
        topFace={settings.topFace}
        gyroStraightFront={gyroStraightFront}
        followLiveGyro={followLiveGyro}
        hideTimerWhileSolving={settings.hideTimerWhileSolving}
        timerStartHostMs={timerStartHostMs}
        elapsedMs={elapsedMs}
        canManuallyStopSolving={canManuallyStopSolving}
        onManualStop={() => void stopTimerNow(false)}
        onAbort={() => void abortActiveSolve('Abort')}
      />
    );
  }

  const scrambleBasePx = isDesktop ? 28 : 22;
  const scrambleScaleStyle = {
    fontSize: `${Math.round(scrambleBasePx * (settings.scrambleTextScale / 100))}px`,
  };

  const smartCubeSize = isDesktop ? 276 : 224;
  const timeGlideOffsetPx = Math.round(smartCubeSize / 2) + 6;

  // Compact 5-row NOW / BEST stats for Mobile split footer (single, ao5, ao12, ao50, ao100)
  const mobileFooterStats = stats.slice(0, 5);

  return (
    <div className="w-full max-w-[1640px] mx-auto px-3 sm:px-7 xl:px-10 pt-2 pb-1 sm:py-3 flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* MOBILE FLOATING TOP PILL HEADER (Acubemy Style: Default Session v | ● 63% v) */}
      <div className="sm:hidden mb-1.5 shrink-0">
        <div className="rounded-full border border-[var(--color-border-subtle)] bg-[var(--color-surface)] px-2 py-0.5 flex items-center justify-between gap-1.5 shadow-[var(--shadow-panel)]">
          {/* Session Dropdown */}
          <div ref={sessionMenuRef} className="relative flex-1 min-w-0">
            <button
              type="button"
              onClick={() => {
                setSessionMenuOpen((v) => !v);
                setConfirmClearSession(false);
              }}
              aria-expanded={sessionMenuOpen}
              className={`min-h-10 max-w-full px-2.5 rounded-full inline-flex items-center gap-1.5 text-sm font-medium cursor-pointer transition-colors ${
                isIncognitoSession
                  ? 'text-[var(--color-purple-text)] hover:bg-[var(--color-purple-soft)]'
                  : 'hover:bg-[var(--color-surface-elevated)]/60'
              }`}
            >
              {isIncognitoSession && (
                <EyeOff className="h-3.5 w-3.5 shrink-0 text-[var(--color-purple)]" aria-hidden="true" />
              )}
              <span className="truncate">{activeSession?.name ?? 'Default Session'}</span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-[var(--color-muted-foreground)] transition-transform ${
                  sessionMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {sessionMenuOpen && (
              <div className="absolute left-0 mt-2 w-64 rounded-2xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-1.5 shadow-2xl z-50">
                <div className="max-h-56 overflow-y-auto">
                  {sessions.map((s) => {
                    const active = s.id === activeSessionId;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          setSessionMenuOpen(false);
                          setConfirmClearSession(false);
                          void selectSession(s.id);
                        }}
                        className="w-full min-h-11 px-3 rounded-xl flex items-center justify-between gap-2 text-sm hover:bg-[var(--color-surface-elevated)] cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          {s.incognito && (
                            <EyeOff className="h-3.5 w-3.5 shrink-0 text-[var(--color-purple)]" aria-hidden="true" />
                          )}
                          <span className="truncate">{s.name}</span>
                        </span>
                        {active && <Check className="h-4 w-4 text-[var(--color-accent)] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
                <div className="my-1 border-t border-[var(--color-border)]" />
                {activeSession && (
                  <button
                    type="button"
                    data-testid="mobile-dropdown-toggle-incognito-btn"
                    onClick={() => {
                      void setSessionIncognito(activeSession.id, !isIncognitoSession);
                      setSessionMenuOpen(false);
                    }}
                    className="w-full min-h-11 px-3 rounded-xl flex items-center justify-between gap-2 text-xs font-medium text-[var(--color-foreground-secondary)] hover:bg-[var(--color-surface-elevated)] cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <EyeOff
                        className={`h-4 w-4 ${isIncognitoSession ? 'text-[var(--color-purple)]' : 'text-[var(--color-muted-foreground)]'}`}
                        aria-hidden="true"
                      />
                      <span>{isIncognitoSession ? 'Tắt ẩn danh' : 'Bật ẩn danh (Incognito)'}</span>
                    </span>
                    {isIncognitoSession && (
                      <span className="rounded-full bg-[var(--color-purple-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--color-purple-text)]">
                        ON
                      </span>
                    )}
                  </button>
                )}
                {solves.length > 0 && (
                  <button
                    type="button"
                    data-testid="mobile-dropdown-clear-solves-btn"
                    onClick={() => {
                      if (!confirmClearSession) {
                        setConfirmClearSession(true);
                        return;
                      }
                      setConfirmClearSession(false);
                      setSessionMenuOpen(false);
                      void clearSessionSolves(activeSessionId);
                    }}
                    className={`w-full min-h-11 px-3 rounded-xl flex items-center gap-2 text-xs font-medium cursor-pointer transition-colors ${
                      confirmClearSession
                        ? 'bg-[var(--color-destructive)] text-white font-semibold'
                        : 'text-[var(--color-destructive-text)] hover:bg-[var(--color-destructive)]/12'
                    }`}
                  >
                    <Eraser className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      {confirmClearSession
                        ? `Bấm lại để xóa ${solves.length} lượt`
                        : `Xóa toàn bộ lượt giải (${solves.length})`}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSessionMenuOpen(false);
                    setConfirmClearSession(false);
                    setSessionsSheetOpen(true);
                  }}
                  className="w-full min-h-11 px-3 rounded-xl flex items-center gap-2 text-xs font-medium text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] hover:bg-[var(--color-surface-elevated)] cursor-pointer"
                >
                  <Settings2 className="h-4 w-4" />
                  <span>Quản lý sessions</span>
                </button>
              </div>
            )}
          </div>

          <div className="shrink-0">
            <CubeConnectionPill />
          </div>
        </div>
        {isIncognitoSession && (
          <div
            data-testid="mobile-incognito-banner"
            className="mt-1.5 flex items-center justify-center gap-1.5 rounded-full border border-[var(--color-purple)]/30 bg-[var(--color-purple-soft)]/90 px-3 py-1 text-[11px] font-medium text-[var(--color-purple-text)]"
          >
            <EyeOff className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>Ẩn danh (Incognito) · Không lưu lịch sử &amp; SRS</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[225px_1fr_225px] xl:grid-cols-[245px_1fr_245px] gap-2 lg:gap-6 xl:gap-10 flex-1 min-h-0 items-stretch overflow-hidden">
        {/* LEFT SIDEBAR (Desktop): Symmetric compact Acubemy Session Pill & Borderless TPS/TIME List */}
        <aside className="hidden lg:flex flex-col gap-3 pt-1">
          <div ref={desktopSessionRef} className="relative flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setDesktopSessionOpen((v) => !v);
                setConfirmClearSession(false);
              }}
              aria-expanded={desktopSessionOpen}
              aria-label="Chọn session"
              className={`flex-1 min-w-0 h-10 px-3.5 rounded-full border inline-flex items-center justify-between gap-2 text-sm font-medium cursor-pointer transition-colors ${
                isIncognitoSession
                  ? 'border-[var(--color-purple)]/40 bg-[var(--color-purple-soft)] text-[var(--color-purple-text)] hover:bg-[#2A2635]'
                  : 'border-[var(--color-border-subtle)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-elevated)] text-[var(--color-foreground-secondary)]'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 min-w-0">
                {isIncognitoSession && (
                  <EyeOff className="h-3.5 w-3.5 shrink-0 text-[var(--color-purple)]" aria-hidden="true" />
                )}
                <span className="truncate">{activeSession?.name ?? 'Default Session'}</span>
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-[var(--color-muted-foreground)] transition-transform ${
                  desktopSessionOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
            <button
              type="button"
              onClick={() => setSessionsSheetOpen(true)}
              aria-label="Quản lý hoặc tạo session mới"
              className="h-10 w-10 shrink-0 inline-flex items-center justify-center rounded-full border border-[var(--color-border-subtle)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-elevated)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer transition-colors"
            >
              <Plus className="h-4 w-4" />
            </button>

            {desktopSessionOpen && (
              <div className="absolute left-0 top-full mt-2 w-64 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-1.5 shadow-[var(--shadow-panel)] z-50">
                <div className="max-h-56 overflow-y-auto">
                  {sessions.map((s) => {
                    const active = s.id === activeSessionId;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          setDesktopSessionOpen(false);
                          setConfirmClearSession(false);
                          void selectSession(s.id);
                        }}
                        className="w-full min-h-11 px-3 rounded-xl flex items-center justify-between gap-2 text-sm hover:bg-[var(--color-surface-elevated)] cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          {s.incognito && (
                            <EyeOff className="h-3.5 w-3.5 shrink-0 text-[var(--color-purple)]" aria-hidden="true" />
                          )}
                          <span className="truncate">{s.name}</span>
                        </span>
                        {active && <Check className="h-4 w-4 text-[var(--color-accent)] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
                <div className="my-1 border-t border-[var(--color-border)]" />
                {activeSession && (
                  <button
                    type="button"
                    data-testid="dropdown-toggle-incognito-btn"
                    onClick={() => {
                      void setSessionIncognito(activeSession.id, !isIncognitoSession);
                      setDesktopSessionOpen(false);
                    }}
                    className="w-full min-h-11 px-3 rounded-xl flex items-center justify-between gap-2 text-xs font-medium text-[var(--color-foreground-secondary)] hover:bg-[var(--color-surface-elevated)] cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <EyeOff
                        className={`h-4 w-4 ${isIncognitoSession ? 'text-[var(--color-purple)]' : 'text-[var(--color-muted-foreground)]'}`}
                        aria-hidden="true"
                      />
                      <span>{isIncognitoSession ? 'Tắt ẩn danh' : 'Bật ẩn danh (Incognito)'}</span>
                    </span>
                    {isIncognitoSession && (
                      <span className="rounded-full bg-[var(--color-purple-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--color-purple-text)]">
                        ON
                      </span>
                    )}
                  </button>
                )}
                {solves.length > 0 && (
                  <button
                    type="button"
                    data-testid="dropdown-clear-solves-btn"
                    onClick={() => {
                      if (!confirmClearSession) {
                        setConfirmClearSession(true);
                        return;
                      }
                      setConfirmClearSession(false);
                      setDesktopSessionOpen(false);
                      void clearSessionSolves(activeSessionId);
                    }}
                    className={`w-full min-h-11 px-3 rounded-xl flex items-center gap-2 text-xs font-medium cursor-pointer transition-colors ${
                      confirmClearSession
                        ? 'bg-[var(--color-destructive)] text-white font-semibold'
                        : 'text-[var(--color-destructive-text)] hover:bg-[var(--color-destructive)]/12'
                    }`}
                  >
                    <Eraser className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      {confirmClearSession
                        ? `Bấm lại để xóa ${solves.length} lượt`
                        : `Xóa toàn bộ lượt giải (${solves.length})`}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDesktopSessionOpen(false);
                    setConfirmClearSession(false);
                    setSessionsSheetOpen(true);
                  }}
                  className="w-full min-h-11 px-3 rounded-xl flex items-center gap-2 text-xs font-medium text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] hover:bg-[var(--color-surface-elevated)] cursor-pointer"
                >
                  <Settings2 className="h-4 w-4" />
                  <span>Quản lý sessions</span>
                </button>
              </div>
            )}
          </div>

          {isIncognitoSession && (
            <div
              data-testid="desktop-incognito-banner"
              className="rounded-xl border border-[var(--color-purple)]/30 bg-[var(--color-purple-soft)]/80 px-3 py-2 flex items-start gap-2 text-[11px] text-[var(--color-purple-text)] leading-snug"
            >
              <EyeOff className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[var(--color-purple)]" aria-hidden="true" />
              <span>Ẩn danh · Không tính vào Lịch sử, Insights &amp; SRS</span>
            </div>
          )}

          {/* Virtualized Desktop Solve List (Quiet Acubemy Borderless Floating Table) */}
          <SolveSidebarList
            solves={solves}
            bestSingle={bestSingle}
            confirmClearSession={confirmClearSession}
            onToggleClear={() => {
              if (!confirmClearSession) {
                setConfirmClearSession(true);
                return;
              }
              setConfirmClearSession(false);
              void clearSessionSolves(activeSessionId);
            }}
            onCancelClear={() => {
              if (confirmClearSession) setConfirmClearSession(false);
            }}
            onOpenSolveDetail={(id) => void openSolveDetail(id)}
          />
        </aside>

        {/* CENTER WORKSPACE (Strict 100dvh no-scroll fit on Mobile & Desktop) */}
        <section className="flex flex-col items-center justify-between lg:justify-center w-full flex-1 min-h-0 lg:pb-6 gap-1 sm:gap-3 overflow-hidden">
          {/* Scramble Header: < #606 [3x3x3] > */}
          <div className="w-full shrink-0 flex flex-col items-center gap-0.5 sm:gap-2">
            <ScrambleHeaderBar
              isScrambleReadyNoInspect={isScrambleReadyNoInspect}
              solveNumber={solves.length + 1}
              scrambleHistoryIdx={scrambleHistoryIdx}
              scrambleFrontierIdx={scrambleFrontierIdx}
              scramblePresetRef={scramblePresetRef}
              scramblePresetOpen={scramblePresetOpen}
              setScramblePresetOpen={setScramblePresetOpen}
              switchingPreset={switchingPreset}
              scramblePresetPillLabel={scramblePresetPillLabel}
              activeSession={activeSession}
              activeScramblePreset={activeScramblePreset}
              onPrevScramble={prevScramble}
              onNextScramble={() => void nextScramble()}
              onSelectPreset={(presetId) => {
                setScramblePresetOpen(false);
                setSwitchingPreset(true);
                void setSessionScramblePreset(presetId).finally(() => {
                  setSwitchingPreset(false);
                });
              }}
            />

            {/* Live Smart-Cube Scramble Area — fixed-box GPU scale prevents ANY reflow jump while turning! */}
            <div
              data-testid="scramble-display"
              className={`w-full max-w-[650px] flex flex-col items-center justify-center px-1 sm:px-2 ${
                isScrambleReadyNoInspect ? 'min-h-[38px] sm:min-h-[54px]' : 'min-h-[52px] sm:min-h-[88px]'
              }`}
            >
              {!isRegularMode && scrambleTracker.recoveryMoves.length > 0 ? (
                <div
                  data-testid="scramble-recovery"
                  className="scramble-banner-enter flex flex-col items-center gap-1"
                >
                  <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 font-mono-tabular text-3xl sm:text-4xl font-bold text-[var(--color-destructive)]">
                    {scrambleTracker.recoveryMoves.map((m, i) => (
                      <span key={`rec-${i}-${m}`}>{m}</span>
                    ))}
                  </div>
                  <span className="text-[11px] text-[var(--color-destructive-text)]">
                    Xoay bước màu đỏ để hoàn tác nước nhầm
                  </span>
                </div>
              ) : isScrambleReadyNoInspect ? (
                <p
                  data-testid="you-can-start"
                  className="scramble-banner-enter font-mono-tabular text-2xl sm:text-[28px] font-normal text-[var(--color-muted-foreground)] tracking-tight"
                >
                  You can start!
                </p>
              ) : isHandScramble ? (
                <div className="flex flex-col items-center gap-2">
                  <p className="text-xs text-[var(--color-muted-foreground)]">
                    Chế độ Xáo tay tự do (Hand Scramble)
                    {!isRegularMode && settings.handScrambleF4Finish ? ' · Xoay F8 khi xong' : ''}
                  </p>
                  {!isRegularMode && settings.handScrambleDoneButton && (
                    <button
                      type="button"
                      onClick={finishHandScramble}
                      className="min-h-11 px-5 rounded-full bg-[var(--color-accent)] text-[var(--color-on-accent)] text-xs font-semibold cursor-pointer"
                    >
                      Done Scrambling
                    </button>
                  )}
                </div>
              ) : (
                <ScrambleTokenSequence
                  tracker={scrambleTracker}
                  interactive={!isRegularMode && connectionStatus === 'connected'}
                  wcaNotation={settings.wcaNotation}
                  variant="playground"
                  style={scrambleScaleStyle}
                />
              )}
            </div>
          </div>

          {/* Visual Area: Regular Mode shows 2D Flat Scramble Net + Timer; Smart Mode shows Centered Big 3D Cube + Acubemy Post-Solve Overlay with Smooth Slide-Down Transitions */}
          {isRegularMode ? (
            <div
              data-testid="timer-touch-zone"
              onPointerDown={handleStagePointerDown}
              onPointerUp={() => releaseHold()}
              onPointerCancel={() => releaseHold()}
              aria-label="Vùng bấm giờ — nhấn giữ để sẵn sàng, thả để bắt đầu, chạm để dừng"
              className="flex-1 w-full min-h-0 flex flex-col items-center justify-center gap-4 select-none touch-none cursor-pointer"
            >
              {settings.showScramblePreview && !isHandScramble && scramble ? (
                <div
                  data-testid="regular-scramble-preview"
                  className="py-1 flex flex-col items-center gap-1.5"
                >
                  <FlatScrambleNet scramble={scramble} />
                  <span className="font-mono-tabular text-[11px] text-[var(--color-muted-foreground)]">
                    Chế độ Rubik thường · giữ{' '}
                    <span className="text-[var(--color-accent)]">[Space / Chạm]</span> để bấm giờ
                  </span>
                </div>
              ) : (
                <p className="py-1 font-mono-tabular text-xs text-[var(--color-muted-foreground)]">
                  Chế độ Rubik thường · giữ{' '}
                  <span className="text-[var(--color-accent)]">[Space / Chạm]</span> để bấm giờ
                </p>
              )}

              <div className="w-full max-w-md py-1.5 rounded-2xl flex flex-col items-center justify-center">
                <div className="flex items-center justify-center gap-2.5">
                  {latestSolve?.penalty === 'dnf' && (
                    <span className="rounded-lg bg-[var(--color-destructive)] px-2.5 py-1 font-mono-tabular text-xl font-bold text-white">
                      DNF
                    </span>
                  )}
                  <div
                    data-testid="timer-display"
                    className={`font-mono-tabular text-6xl sm:text-[78px] xl:text-[86px] leading-none font-medium tracking-tight transition-colors ${timerColorClass}`}
                  >
                    {latestSolve
                      ? latestSolve.penalty === 'dnf'
                        ? `(${formatTimeMs(latestSolve.timeMs)})`
                        : formatTimeMs(latestSolve.timeMs)
                      : formatTimeMs(0)}
                  </div>
                  {latestSolve?.penalty === '+2' && <Plus2Badge size="hero" />}
                </div>

                {timerPhase === 'ready' && (
                  <p
                    className={`mt-1 text-xs font-medium ${
                      manualHoldReady
                        ? 'text-[var(--color-optimal)]'
                        : 'text-[var(--color-muted-foreground)]'
                    }`}
                  >
                    {holdingForInspection ? 'Thả tay để bắt đầu quan sát 15s' : 'Thả tay để bắt đầu'}
                  </p>
                )}
              </div>

              {timerPhase === 'finished' && latestSolve && (
                <div className="shrink-0 flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void toggleSolvePenalty(
                        latestSolve.id,
                        latestSolve.penalty === '+2' ? 'none' : '+2',
                      )
                    }
                    className={`h-8 sm:h-9 px-3.5 sm:px-4 rounded-full border font-mono-tabular text-xs font-semibold cursor-pointer transition-colors ${
                      latestSolve.penalty === '+2'
                        ? 'border-[#E67E22]/50 bg-[#B8500B] text-white'
                        : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                    }`}
                  >
                    +2
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void toggleSolvePenalty(
                        latestSolve.id,
                        latestSolve.penalty === 'dnf' ? 'none' : 'dnf',
                      )
                    }
                    className={`h-8 sm:h-9 px-3.5 sm:px-4 rounded-full border font-mono-tabular text-xs font-semibold cursor-pointer transition-colors ${
                      latestSolve.penalty === 'dnf'
                        ? 'border-[var(--color-destructive)] bg-[var(--color-destructive)] text-white'
                        : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                    }`}
                  >
                    DNF
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeSolve(latestSolve.id)}
                    aria-label="Xóa lượt vừa giải"
                    className="h-8 w-8 sm:h-9 sm:w-9 inline-flex items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-destructive)] hover:bg-[var(--color-destructive)]/15 cursor-pointer transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div
              data-testid="timer-touch-zone"
              onPointerDown={handleStagePointerDown}
              onPointerUp={() => releaseHold()}
              onPointerCancel={() => releaseHold()}
              aria-label="Vùng bấm giờ — nhấn giữ khối Rubik hoặc khoảng trống để sẵn sàng, thả để bắt đầu"
              className="flex-1 w-full min-h-0 flex flex-col items-center justify-center select-none touch-none cursor-pointer"
            >
              <div
                className={`w-full flex flex-col items-center justify-center transition-transform duration-350 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  showFinishedHero || hideDisconnectedCubeOnHold
                    ? 'translate-y-0'
                    : 'translate-y-6 sm:translate-y-7'
                }`}
              >
                {/* Centered Big 3D Cube Stage + Gliding Hero Time Overlay */}
              <div className="relative w-full flex flex-col items-center justify-center">
                <div
                  className={`relative flex flex-col items-center justify-center transition-opacity duration-200 ${
                    hideDisconnectedCubeOnHold ? 'opacity-0 pointer-events-none' : 'opacity-100'
                  }`}
                  style={{ height: `${smartCubeSize}px` }}
                >
                  <Cube3D
                    facelets={displayFacelets}
                    lastMove={lastCubeMove}
                    size={smartCubeSize}
                    topFace={settings.topFace}
                    straightFront={gyroStraightFront}
                    followLiveGyro={followLiveGyro}
                    dimmed={(connectionStatus !== 'connected' && !isImmersive) || showFinishedHero}
                    hoverFloat={
                      settings.hoverAnimation &&
                      timerPhase === 'idle' &&
                      !isActivelyScrambling &&
                      !showFinishedHero
                    }
                  />
                  {connectionStatus === 'connected' && (
                    <div
                      aria-hidden="true"
                      className={`w-36 sm:w-44 h-3.5 rounded-full bg-black/50 blur-md -mt-2 pointer-events-none transition-opacity duration-300 ${
                        showFinishedHero ? 'opacity-15' : 'opacity-100'
                      }`}
                    />
                  )}

                  {/* Disconnected Centered Connect CTA over Cube */}
                  {connectionStatus !== 'connected' && (
                    <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => void connectSmartCube(false)}
                        className="min-h-[46px] px-6 sm:px-7 inline-flex items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-elevated)]/95 hover:bg-[var(--color-blue-soft-hover)] text-sm sm:text-[15px] font-medium text-[var(--color-ble)] shadow-lg cursor-pointer transition-colors"
                      >
                        <Bluetooth className="h-4 w-4" />
                        <span>Connect</span>
                      </button>
                      <span className="font-mono-tabular text-xs text-[var(--color-muted-foreground)] whitespace-nowrap">
                        <span className="hidden sm:inline">
                          or hold <span className="font-semibold text-[var(--color-accent)]">[SPACE]</span> to start timer
                        </span>
                        <span className="sm:hidden">
                          hoặc giữ <span className="font-semibold text-[var(--color-accent)]">màn hình</span> để bấm giờ
                        </span>
                      </span>
                    </div>
                  )}
                </div>

                {/* Single Gliding Time + Post-Solve Telemetry Layer:
                    - Finished solve: centered dead-on over the dimmed cube (Acubemy style) with TPS | turns | fluency
                    - Scrambling / newly connected / ready: smoothly glides down below the cube showing ONLY time! */}
                <div
                  className="absolute inset-x-0 top-1/2 z-10 flex flex-col items-center justify-center pointer-events-none transition-transform duration-350 ease-[cubic-bezier(0.22,1,0.36,1)]"
                  style={{
                    transform: showFinishedHero
                      ? 'translateY(-50%) scale(1)'
                      : hideDisconnectedCubeOnHold
                        ? 'translateY(-50%) scale(1.12)'
                        : `translateY(${timeGlideOffsetPx}px) scale(0.8)`,
                  }}
                >
                  <div className="flex items-center justify-center gap-2.5 px-4 py-1 rounded-2xl">
                    {latestSolve?.penalty === 'dnf' && (
                      <span className="rounded-lg bg-[var(--color-destructive)] px-2.5 py-1 font-mono-tabular text-xl font-bold text-white">
                        DNF
                      </span>
                    )}
                    <span
                      data-testid="timer-display"
                      className={`font-mono-tabular font-medium leading-none tracking-tight transition-colors ${timerColorClass} text-[54px] sm:text-[72px] xl:text-[78px]`}
                    >
                      {latestSolve
                        ? latestSolve.penalty === 'dnf'
                          ? `(${formatTimeMs(latestSolve.timeMs)})`
                          : formatTimeMs(latestSolve.timeMs)
                        : formatTimeMs(0)}
                    </span>
                    {latestSolve?.penalty === '+2' && <Plus2Badge size="hero" />}
                  </div>

                  {/* TPS | turns | fluency — smoothly slides down & fades out when scrambling/idle */}
                  {latestSolve?.isSmartCube && (
                    <p
                      aria-hidden={!showFinishedHero}
                      className={`mt-2 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5 font-mono-tabular text-[13px] sm:text-[15px] text-[var(--color-muted-foreground)] text-center transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        showFinishedHero
                          ? 'opacity-100 translate-y-0'
                          : 'opacity-0 translate-y-5 pointer-events-none'
                      }`}
                    >
                      <span className="whitespace-nowrap">
                        {latestSolve.tps !== null ? `${latestSolve.tps.toFixed(2)} TPS` : '- TPS'}
                      </span>
                      <span aria-hidden="true" className="opacity-50">|</span>
                      <span className="whitespace-nowrap">
                        {latestSolve.stm !== null ? `${latestSolve.stm} turns` : '- turns'}
                      </span>
                      <span aria-hidden="true" className="opacity-50">|</span>
                      <span className="whitespace-nowrap">
                        {latestSolve.fluencyPct != null ? `${latestSolve.fluencyPct}% fluency` : '—'}
                      </span>
                    </p>
                  )}

                  {timerPhase === 'ready' && manualHoldReady && (
                    <p className="mt-1 text-xs font-medium text-[var(--color-optimal)]">
                      {holdingForInspection
                        ? 'Thả tay để bắt đầu quan sát 15s'
                        : 'Thả tay để bắt đầu (nhấn để dừng)'}
                    </p>
                  )}
                </div>
              </div>

              {/* Below-Cube Details Slot (steady height keeps Cube optically centered with ZERO layout shift!):
                  - Finished solve: CFOP Phase Bar + [+2 | DNF | Xóa] smoothly visible
                  - Scrambling / newly connected / ready: smoothly slides DOWN & fades out while Time glides into this slot! */}
              <div
                data-testid="post-solve-overlay"
                className="w-full min-h-[100px] sm:min-h-[116px] pt-2 sm:pt-3 px-1 sm:px-2 flex flex-col items-center justify-start"
              >
                <div
                  aria-hidden={!showFinishedHero}
                  className={`w-full flex flex-col items-center gap-2.5 sm:gap-3 transition-all duration-350 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    showFinishedHero
                      ? 'opacity-100 translate-y-0 pointer-events-auto'
                      : 'opacity-0 translate-y-8 pointer-events-none'
                  }`}
                >
                  {postSolveCfop && latestSolve && (
                    <div data-no-timer-hold="true" className="w-full flex justify-center">
                      <CfopPhaseBar
                        cfop={postSolveCfop}
                        tooltipPlacement="top"
                        isSingleSolve
                        onOpenDetail={() => void openSolveDetail(latestSolve.id)}
                        className="max-w-[560px] px-1 sm:px-2"
                      />
                    </div>
                  )}

                  {latestSolve && (
                    <div className="shrink-0 flex items-center justify-center gap-2">
                      <button
                        type="button"
                        tabIndex={showFinishedHero ? 0 : -1}
                        onClick={() =>
                          void toggleSolvePenalty(
                            latestSolve.id,
                            latestSolve.penalty === '+2' ? 'none' : '+2',
                          )
                        }
                        className={`h-8 sm:h-9 px-3.5 sm:px-4 rounded-full border font-mono-tabular text-xs font-semibold cursor-pointer transition-colors ${
                          latestSolve.penalty === '+2'
                            ? 'border-[#E67E22]/50 bg-[#B8500B] text-white'
                            : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                        }`}
                      >
                        +2
                      </button>
                      <button
                        type="button"
                        tabIndex={showFinishedHero ? 0 : -1}
                        onClick={() =>
                          void toggleSolvePenalty(
                            latestSolve.id,
                            latestSolve.penalty === 'dnf' ? 'none' : 'dnf',
                          )
                        }
                        className={`h-8 sm:h-9 px-3.5 sm:px-4 rounded-full border font-mono-tabular text-xs font-semibold cursor-pointer transition-colors ${
                          latestSolve.penalty === 'dnf'
                            ? 'border-[var(--color-destructive)] bg-[var(--color-destructive)] text-white'
                            : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                        }`}
                      >
                        DNF
                      </button>
                      <button
                        type="button"
                        tabIndex={showFinishedHero ? 0 : -1}
                        onClick={() => void removeSolve(latestSolve.id)}
                        aria-label="Xóa lượt vừa giải"
                        className="h-8 w-8 sm:h-9 sm:w-9 inline-flex items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-destructive)] hover:bg-[var(--color-destructive)]/15 cursor-pointer transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
              </div>
            </div>
          )}

          {/* Post-Solve Refresh / Slow / Learn Suggestion Card */}
          {!isRegularMode && (
            <HabitBanner
              detail={lastSolveDetail}
              suggestions={postSolveSuggestions}
              wcaNotation={settings.wcaNotation}
              onAcceptSuggestion={(s) => void handleAcceptSuggestion(s)}
              onDismissSuggestion={dismissTopSuggestion}
              onOpenAnalysis={() => {
                if (latestSolve) void openSolveDetail(latestSolve.id);
              }}
              onOpenCase={(caseId, direction) => openAlgorithmCase(caseId, direction)}
            />
          )}

          {/* ALWAYS-VISIBLE 2-COLUMN MOBILE FOOTER TABLE + SLIDE-UP LATEST SOLVE ANALYSIS ARROW */}
          <div className="lg:hidden w-full shrink-0 pt-1">
            <div className="grid grid-cols-[1fr_1.15fr] gap-3 px-1 font-mono-tabular text-xs">
              {/* Left: Latest 5 Solves (TPS | TIME) */}
              <div>
                <div className="grid grid-cols-[44px_1fr] pb-0.5 text-[10.5px] uppercase tracking-wider text-[var(--color-disabled)]">
                  <span>TPS</span>
                  <span>TIME</span>
                </div>
                <div>
                  {solves.length === 0 ? (
                    <p className="py-1.5 text-[11px] text-[var(--color-muted-foreground)]">—</p>
                  ) : (
                    solves.slice(0, 5).map((s) => {
                      const eff = getEffectiveTimeMs(s);
                      const isPb = bestSingle !== null && Number.isFinite(eff) && eff === bestSingle;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => void openSolveDetail(s.id)}
                          className="w-full h-6 grid grid-cols-[44px_1fr] items-center text-left hover:bg-[var(--color-surface)] rounded px-0.5 cursor-pointer"
                        >
                          <span className="text-[var(--color-muted-foreground)]">
                            {s.tps !== null ? s.tps.toFixed(2) : '-'}
                          </span>
                          <span className="truncate">
                            {s.penalty === 'dnf' ? (
                              <span className="inline-flex items-center gap-1">
                                <span className="rounded bg-[var(--color-destructive)] px-1 text-[9px] font-bold text-white">
                                  DNF
                                </span>
                                <span className="text-[var(--color-muted-foreground)]">
                                  ({formatTimeMs(s.timeMs)})
                                </span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 min-w-0">
                                <span className={isPb ? 'text-[var(--color-accent)] font-semibold' : ''}>
                                  {formatTimeMs(s.timeMs)}
                                </span>
                                {s.penalty === '+2' && <Plus2Badge size="xs" />}
                              </span>
                            )}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Right: NOW | BEST (single, ao5, ao12, ao50, ao100) */}
              <div>
                <div className="grid grid-cols-[44px_1fr_1fr] pb-0.5 text-[10.5px] uppercase tracking-wider text-[var(--color-disabled)] text-right">
                  <span />
                  <span>NOW</span>
                  <span>BEST</span>
                </div>
                <div>
                  {mobileFooterStats.map((row) => {
                    const isPb =
                      row.now !== null &&
                      row.best !== null &&
                      Number.isFinite(row.now) &&
                      row.now === row.best;
                    const nowHasPlus2 =
                      row.key === 'single' &&
                      row.nowStartIdx !== null &&
                      solves[row.nowStartIdx]?.penalty === '+2';
                    const bestHasPlus2 =
                      row.key === 'single' &&
                      row.bestStartIdx !== null &&
                      solves[row.bestStartIdx]?.penalty === '+2';
                    const nowDisplayMs =
                      nowHasPlus2 && row.nowStartIdx !== null
                        ? solves[row.nowStartIdx]!.timeMs
                        : row.now;
                    const bestDisplayMs =
                      bestHasPlus2 && row.bestStartIdx !== null
                        ? solves[row.bestStartIdx]!.timeMs
                        : row.best;
                    return (
                  <div
                    key={row.label}
                    className={`grid grid-cols-[44px_1fr_1fr] items-center h-6 text-right ${
                      isPb ? 'text-[var(--color-accent)] font-semibold' : ''
                    }`}
                  >
                    <span className={isPb ? 'text-[var(--color-accent)]' : 'text-[var(--color-muted-foreground)]'}>
                      {row.label}
                    </span>
                    {row.now !== null ? (
                      <button
                        type="button"
                        onClick={() => handleSelectStat(row.key, 'now')}
                        className="h-6 flex items-center justify-end gap-1 hover:text-[var(--color-accent)] cursor-pointer"
                      >
                        <span>{formatTimeMs(nowDisplayMs)}</span>
                        {nowHasPlus2 && <Plus2Badge size="xs" />}
                      </button>
                    ) : (
                      <span>-</span>
                    )}
                    {row.best !== null ? (
                      <button
                        type="button"
                        onClick={() => handleSelectStat(row.key, 'best')}
                        className={`h-6 flex items-center justify-end gap-1 hover:text-[var(--color-accent)] cursor-pointer ${
                          isPb ? 'text-[var(--color-accent)]' : 'text-[var(--color-muted-foreground)]'
                        }`}
                      >
                        <span>{formatTimeMs(bestDisplayMs)}</span>
                        {bestHasPlus2 && <Plus2Badge size="xs" />}
                      </button>
                    ) : (
                      <span className={isPb ? 'text-[var(--color-accent)]' : 'text-[var(--color-muted-foreground)]'}>
                        -
                      </span>
                    )}
                  </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Up-Arrow Trigger: slides up latest solve CFOP analysis sheet from bottom */}
            {latestSolve && (
              <div className="flex justify-center pt-0.5">
                <button
                  type="button"
                  data-testid="mobile-latest-analysis-btn"
                  onClick={() => void openSolveDetail(latestSolve.id)}
                  aria-label="Mở phân tích lượt giải mới nhất"
                  title="Phân tích lượt giải mới nhất"
                  className="h-8 w-16 inline-flex items-center justify-center rounded-full text-[var(--color-muted-foreground)] hover:text-[var(--color-accent)] hover:bg-[var(--color-surface)] transition-colors cursor-pointer"
                >
                  <ChevronUp className="h-5 w-5" />
                </button>
              </div>
            )}
          </div>

          {/* Dev/Test Mock GAN i4 Toolbar (visible ONLY in Smart mode when ?mockCube=1 or mock already connected) */}
          {!isRegularMode && (isMockUrl || isMockCube) && (
            <div
              data-testid="mock-cube-toolbar"
              className="w-full max-w-xl rounded-xl border border-dashed border-[var(--color-ble)]/50 bg-[var(--color-ble)]/5 p-2.5 flex flex-wrap items-center justify-center gap-2 text-xs"
            >
              <span className="inline-flex items-center gap-1 font-mono-tabular text-[var(--color-ble)]">
                <FlaskConical className="h-3.5 w-3.5" />
                <span>Mock GAN i4:</span>
              </span>
              <button
                type="button"
                onClick={() => void handleMockDemo('scramble')}
                className="min-h-11 px-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-[var(--color-surface-elevated)] cursor-pointer"
              >
                Auto Scramble
              </button>
              <button
                type="button"
                onClick={() => void handleMockDemo('turnR')}
                className="min-h-11 px-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-[var(--color-surface-elevated)] cursor-pointer"
              >
                Xoay R
              </button>
              <button
                type="button"
                onClick={() => void handleMockDemo('wrong')}
                className="min-h-11 px-3 rounded-lg bg-[var(--color-warning)]/15 border border-[var(--color-warning)]/40 text-[var(--color-warning)] cursor-pointer"
              >
                Wrong Move
              </button>
              <button
                type="button"
                onClick={() => void handleMockDemo('solve')}
                className="min-h-11 px-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-[var(--color-surface-elevated)] cursor-pointer"
              >
                Finish Solve
              </button>
              <button
                type="button"
                onClick={() => void handleMockDemo('forgot')}
                className="min-h-11 px-3 rounded-lg bg-[var(--color-accent)]/15 border border-[var(--color-accent)]/40 text-[var(--color-accent)] font-medium cursor-pointer"
              >
                Demo Quên Alg
              </button>
              <button
                type="button"
                onClick={() => void handleMockDemo('u8')}
                className="min-h-11 px-3 rounded-lg bg-[var(--color-destructive)]/15 border border-[var(--color-destructive)]/40 text-[var(--color-destructive)] cursor-pointer"
              >
                Emit U8 Abort
              </button>
            </div>
          )}
        </section>

        {/* RIGHT SIDEBAR (Desktop): Vertically balanced Stats & Sparkline symmetric to Left Sidebar */}
        <aside className="hidden lg:flex lg:flex-col lg:justify-center lg:py-6">
          <StatsPanel solves={solves} onSelectStat={handleSelectStat} />
        </aside>
      </div>

      {/* Clickable Average Statistics Modal (ao5, ao12, ao50, ao100, ao1000) */}
      <AverageStatsModal
        db={db}
        solves={solves}
        sessionName={activeSession?.name ?? 'Default Session'}
        selection={selectedAvgModal}
        onClose={() => setSelectedAvgModal(null)}
        onSelectSolve={(solveId) => {
          setSelectedAvgModal(null);
          void openSolveDetail(solveId);
        }}
        onCopyShare={(text) => {
          void navigator.clipboard?.writeText(text);
          showToast('Đã copy bảng thống kê vào clipboard', 'optimal');
        }}
      />

      {/* Solve Detail, 3D Replay & CFOP Analysis Sheet */}
      <SolveAnalysisDrawer
        solve={selectedSolve}
        solveNumber={
          selectedSolve
            ? solves.length - solves.findIndex((s) => s.id === selectedSolve.id)
            : undefined
        }
        sessionName={activeSession?.name ?? 'Default Session'}
        detail={selectedSolveDetail}
        onClose={() => void openSolveDetail(null)}
        onTogglePlus2={() => {
          if (!selectedSolve) return;
          void toggleSolvePenalty(
            selectedSolve.id,
            selectedSolve.penalty === '+2' ? 'none' : '+2',
          );
        }}
        onToggleDnf={() => {
          if (!selectedSolve) return;
          void toggleSolvePenalty(
            selectedSolve.id,
            selectedSolve.penalty === 'dnf' ? 'none' : 'dnf',
          );
        }}
        onDelete={() => {
          if (!selectedSolve) return;
          void removeSolve(selectedSolve.id);
        }}
        onUseScramble={(s) => {
          setScramble(s);
          showToast('Đã nạp lại scramble này vào Playground', 'info');
        }}
        onStarFinding={(f) => void starFlaggedCase(f)}
        onCopyScramble={(s) => {
          void navigator.clipboard?.writeText(s);
          showToast('Đã copy scramble', 'info');
        }}
      />
    </div>
  );
}
