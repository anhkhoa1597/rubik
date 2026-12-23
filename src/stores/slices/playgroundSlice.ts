import {
  createScrambleTracker,
  generateCfopScramble,
  getLiveGyro,
  isSolved,
} from '../../modules/cube-engine';
import {
  analyzeSolveWithHabits,
  extractPostSolveSuggestions,
  type SavedAlgTarget,
} from '../../modules/cfop-analyzer';
import { ingestSolveIntoSrs } from '../../modules/srs-training';
import {
  listSolvesBySession,
  saveSolveWithDetail,
  toggleStarDirection,
  type SessionRecord,
  type SolveDetailRecord,
  type SolveRecord,
} from '../../modules/storage-backup';
import {
  playAbortCue,
  playReadyBeep,
  playSolvedChime,
} from '../../features/playground/audio';
import {
  buildPlaygroundReconcilePatch,
  generateScrambleForSession,
  getActiveSession,
  pushActiveSolveGyroFrame,
  resetActiveSolveGyroFrames,
  resetSolveClockAnchor,
  snapshotActiveSolveGyroFrames,
  type AppSliceCreator,
  type PlaygroundSlice,
} from './shared';

let isStoppingSolve = false;

export const createPlaygroundSlice: AppSliceCreator<PlaygroundSlice> = (set, get) => ({
  scramble: '',
  scrambleHistory: [],
  scrambleHistoryIdx: 0,
  scrambleTracker: createScrambleTracker(''),
  scrambleProgressIdx: 0,
  scrambleCompleted: false,
  timerPhase: 'idle',
  activeTimerTrigger: 'cube',
  manualHoldReady: false,
  timerStartHostMs: null,
  elapsedMs: 0,
  inspectionElapsedSec: 0,
  inspectionRemainingSec: 15,
  inspectionPenalty: 'none',
  activeSolveIsSmartCube: false,
  activeSolveMoves: [],
  lastSolveCompletedAtMs: null,
  lastSolveId: null,
  lastSolveDetail: null,
  postSolveSuggestions: [],

  resetPlaygroundState: () => {
    const curr = get();
    const activeSess = getActiveSession(curr);
    resetSolveClockAnchor();
    resetActiveSolveGyroFrames();
    curr.gestureDetector.reset();
    const freshTracker = createScrambleTracker(curr.scramble);
    const reconciled = buildPlaygroundReconcilePatch({
      scramble: curr.scramble,
      baseTracker: freshTracker,
      facelets: curr.facelets,
      activeSess,
      settings: curr.settings,
      connectionStatus: curr.connectionStatus,
      timerPhase: 'idle',
      manualHoldReady: false,
    });
    set({
      timerPhase: reconciled.timerPhase,
      manualHoldReady: false,
      timerStartHostMs: null,
      elapsedMs: 0,
      inspectionElapsedSec: 0,
      inspectionRemainingSec: 15,
      inspectionPenalty: 'none',
      activeSolveIsSmartCube: false,
      activeSolveMoves: [],
      scrambleTracker: reconciled.scrambleTracker,
      scrambleProgressIdx: reconciled.scrambleProgressIdx,
      scrambleCompleted: reconciled.scrambleCompleted,
      lastSolveDetail: null,
      lastSolveCompletedAtMs: null,
      postSolveSuggestions: [],
      selectedSolveId: null,
      selectedSolveDetail: null,
    });
  },

  nextScramble: async () => {
    const state = get();
    const activeSess = getActiveSession(state);

    if (state.scrambleHistoryIdx < state.scrambleHistory.length - 1) {
      const nextIdx = state.scrambleHistoryIdx + 1;
      const nextStr = state.scrambleHistory[nextIdx]!;
      state.gestureDetector.reset();
      const reconciled = buildPlaygroundReconcilePatch({
        scramble: nextStr,
        baseTracker: createScrambleTracker(nextStr),
        facelets: state.facelets,
        activeSess,
        settings: state.settings,
        connectionStatus: state.connectionStatus,
        timerPhase: 'idle',
        manualHoldReady: false,
      });
      set({
        scramble: nextStr,
        scrambleHistoryIdx: nextIdx,
        scrambleTracker: reconciled.scrambleTracker,
        scrambleProgressIdx: reconciled.scrambleProgressIdx,
        scrambleCompleted: reconciled.scrambleCompleted,
        timerPhase: reconciled.timerPhase,
        manualHoldReady: false,
        activeSolveMoves: [],
      });
      return;
    }

    const scramble = await generateScrambleForSession(
      activeSess,
      state.solves.length + 1,
      state.settings.crossColorMode,
    );
    const live = get();
    live.gestureDetector.reset();
    const nextHist = scramble
      ? [...live.scrambleHistory.slice(-29), scramble]
      : live.scrambleHistory;
    const reconciled = buildPlaygroundReconcilePatch({
      scramble,
      baseTracker: createScrambleTracker(scramble),
      facelets: live.facelets,
      activeSess: getActiveSession(live),
      settings: live.settings,
      connectionStatus: live.connectionStatus,
      timerPhase: 'idle',
      manualHoldReady: false,
    });
    set({
      scramble,
      scrambleHistory: nextHist,
      scrambleHistoryIdx: Math.max(0, nextHist.length - 1),
      scrambleTracker: reconciled.scrambleTracker,
      scrambleProgressIdx: reconciled.scrambleProgressIdx,
      scrambleCompleted: reconciled.scrambleCompleted,
      timerPhase: reconciled.timerPhase,
      manualHoldReady: false,
      activeSolveMoves: [],
      postSolveSuggestions: [],
    });
  },

  prevScramble: () => {
    const state = get();
    if (state.scrambleHistoryIdx <= 0 || state.scrambleHistory.length === 0) return;
    const prevIdx = state.scrambleHistoryIdx - 1;
    const prevStr = state.scrambleHistory[prevIdx]!;
    state.gestureDetector.reset();
    const reconciled = buildPlaygroundReconcilePatch({
      scramble: prevStr,
      baseTracker: createScrambleTracker(prevStr),
      facelets: state.facelets,
      activeSess: getActiveSession(state),
      settings: state.settings,
      connectionStatus: state.connectionStatus,
      timerPhase: 'idle',
      manualHoldReady: false,
    });
    set({
      scramble: prevStr,
      scrambleHistoryIdx: prevIdx,
      scrambleTracker: reconciled.scrambleTracker,
      scrambleProgressIdx: reconciled.scrambleProgressIdx,
      scrambleCompleted: reconciled.scrambleCompleted,
      timerPhase: reconciled.timerPhase,
      manualHoldReady: false,
      activeSolveMoves: [],
    });
  },

  setScramble: (scramble) => {
    const state = get();
    const nextHist = [...state.scrambleHistory.slice(-29), scramble];
    const reconciled = buildPlaygroundReconcilePatch({
      scramble,
      baseTracker: createScrambleTracker(scramble),
      facelets: state.facelets,
      activeSess: getActiveSession(state),
      settings: state.settings,
      connectionStatus: state.connectionStatus,
      timerPhase: 'idle',
      manualHoldReady: false,
    });
    set({
      scramble,
      scrambleHistory: nextHist,
      scrambleHistoryIdx: nextHist.length - 1,
      scrambleTracker: reconciled.scrambleTracker,
      scrambleProgressIdx: reconciled.scrambleProgressIdx,
      scrambleCompleted: reconciled.scrambleCompleted,
      timerPhase: reconciled.timerPhase,
      manualHoldReady: false,
    });
  },

  setSessionScramblePreset: async (preset) => {
    const state = get();
    const activeSess = getActiveSession(state);
    if (!activeSess) return;

    const updatedSess: SessionRecord = {
      ...activeSess,
      scrambleType: 'random',
      scramblePreset: preset,
    };
    await state.db.sessions.put(updatedSess);
    const sessions = await state.db.sessions.orderBy('createdAt').toArray();
    set({ sessions });

    const nextScrambleStr = await generateCfopScramble({
      preset,
      crossColorMode: state.settings.crossColorMode,
    });
    const live = get();
    live.gestureDetector.reset();
    const nextHist = nextScrambleStr
      ? [...live.scrambleHistory.slice(-29), nextScrambleStr]
      : live.scrambleHistory;
    const reconciled = buildPlaygroundReconcilePatch({
      scramble: nextScrambleStr,
      baseTracker: createScrambleTracker(nextScrambleStr),
      facelets: live.facelets,
      activeSess: updatedSess,
      settings: live.settings,
      connectionStatus: live.connectionStatus,
      timerPhase: 'idle',
      manualHoldReady: false,
    });
    set({
      scramble: nextScrambleStr,
      scrambleHistory: nextHist,
      scrambleHistoryIdx: Math.max(0, nextHist.length - 1),
      scrambleTracker: reconciled.scrambleTracker,
      scrambleProgressIdx: reconciled.scrambleProgressIdx,
      scrambleCompleted: reconciled.scrambleCompleted,
      timerPhase: reconciled.timerPhase,
      manualHoldReady: false,
      activeSolveMoves: [],
      postSolveSuggestions: [],
    });
  },

  finishHandScramble: () => {
    const curr = get();
    const activeSess = getActiveSession(curr);
    const useInspection = activeSess?.inspectionEnabled ?? curr.settings.inspectionEnabled;
    playReadyBeep(curr.settings.soundEnabled && curr.settings.readySounds);
    set({
      scrambleCompleted: true,
      manualHoldReady: false,
      timerPhase: useInspection ? 'inspection' : 'ready',
      inspectionElapsedSec: 0,
      inspectionRemainingSec: 15,
      inspectionPenalty: 'none',
    });
    curr.showToast('Sẵn sàng — xoay cube để bắt đầu!', 'optimal');
  },

  setTimerPhase: (timerPhase) => set({ timerPhase }),
  setManualHoldReady: (manualHoldReady) => set({ manualHoldReady }),

  startTimerNow: (isSmartCube = false, firstMove) => {
    const curr = get();
    curr.gestureDetector.reset();
    const startMs = performance.now();
    const smartCubeConnected =
      isSmartCube || (curr.connectionStatus === 'connected' && curr.settings.cubeMode === 'smart');
    resetActiveSolveGyroFrames();
    if (smartCubeConnected && curr.settings.gyroEnabled) {
      const initialGyro = getLiveGyro();
      if (initialGyro) {
        pushActiveSolveGyroFrame(0, initialGyro, true);
      }
    }
    set({
      timerPhase: 'solving',
      activeTimerTrigger: isSmartCube ? 'cube' : 'manual',
      manualHoldReady: false,
      timerStartHostMs: startMs,
      elapsedMs: 0,
      activeSolveIsSmartCube: smartCubeConnected,
      activeSolveMoves: firstMove ? [firstMove] : [],
      lastSolveDetail: null,
      postSolveSuggestions: [],
    });
  },

  stopTimerNow: async (isSmartCube = false) => {
    const state = get();
    if (state.timerPhase !== 'solving' || isStoppingSolve) return;
    isStoppingSolve = true;

    try {
      const moves = state.activeSolveMoves;
      const isManualStop = state.activeTimerTrigger === 'manual';
      const durationMs =
        !isManualStop && isSmartCube && moves.length >= 2
          ? Math.max(50, Math.round(moves[moves.length - 1]!.timestampMs - moves[0]!.timestampMs))
          : Math.max(
              10,
              Math.round(
                state.timerStartHostMs !== null
                  ? performance.now() - state.timerStartHostMs
                  : state.elapsedMs,
              ),
            );

      set({ timerStartHostMs: null, elapsedMs: durationMs });

      const finalLiveGyro = state.settings.gyroEnabled ? getLiveGyro() : null;
      const recordedGyroFrames = snapshotActiveSolveGyroFrames(durationMs, finalLiveGyro);

      const recordAsSmartCube =
        isSmartCube ||
        (state.activeSolveIsSmartCube &&
          state.scrambleCompleted &&
          moves.length > 0 &&
          isSolved(state.facelets));

      const solveId = `solve-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      let detail: SolveDetailRecord | undefined;
      let stm: number | null = null;
      let tps: number | null = null;
      let fluencyPct: number | null = null;
      let crossMs: number | null = null;
      let f2lMs: number | null = null;
      let ollMs: number | null = null;
      let pllMs: number | null = null;
      let habitDriftCount = 0;

      const activeSess = getActiveSession(state);
      const isIncognito = Boolean(activeSess?.incognito);

      if (recordAsSmartCube && moves.length > 0 && state.lookupIndex) {
        const [prefs, cards] = await Promise.all([
          state.db.algPreferences.toArray(),
          state.db.srsCards.toArray(),
        ]);
        const cardMap = new Map(cards.map((c) => [c.directionalId, c]));
        const savedTargets = new Map<string, SavedAlgTarget>();

        for (const pref of prefs) {
          if (!pref.starred && !pref.selectedVariantId && pref.customVariants.length === 0) {
            continue;
          }
          const resolved = state.lookupIndex.getByDirectionalId(pref.directionalId);
          if (!resolved) continue;

          const customMatch = pref.customVariants.find((v) => v.id === pref.selectedVariantId);
          const builtInMatch = resolved.variants.find((v) => v.id === pref.selectedVariantId);
          const chosen = customMatch ?? builtInMatch ?? resolved.variants[0]!;
          const srsCard = cardMap.get(pref.directionalId);

          savedTargets.set(pref.directionalId, {
            directionalId: pref.directionalId,
            caseId: resolved.caseId,
            direction: resolved.direction,
            moves: chosen.moves,
            stm: chosen.stm,
            baselineExecMs:
              srsCard?.medianExecMs ?? Math.round((chosen.stm / state.settings.targetTps) * 1000),
          });
        }

        const analyzed = analyzeSolveWithHabits({
          scramble: state.scramble,
          moves,
          crossColorMode: state.settings.crossColorMode,
          lookupIndex: state.lookupIndex,
          savedTargets,
          stmThreshold: state.settings.habitStmThreshold,
          timePctThreshold: state.settings.habitTimePctThreshold,
          targetTps: state.settings.targetTps,
        });

        stm = analyzed.totalStm;
        tps = durationMs > 0 ? Number((analyzed.totalStm / (durationMs / 1000)).toFixed(2)) : 0;
        fluencyPct = analyzed.fluencyPct;
        habitDriftCount = isIncognito
          ? 0
          : analyzed.habitFindings.filter((f) => f.queuedForSrs).length;

        for (const p of analyzed.phases) {
          if (p.phase === 'Cross') crossMs = (crossMs ?? 0) + p.durationMs;
          else if (p.phase.startsWith('F2L')) f2lMs = (f2lMs ?? 0) + p.durationMs;
          else if (p.phase === 'OLL') ollMs = (ollMs ?? 0) + p.durationMs;
          else pllMs = (pllMs ?? 0) + p.durationMs;
        }

        detail = {
          solveId,
          moves,
          phases: analyzed.phases,
          habitFindings: isIncognito ? [] : analyzed.habitFindings,
          ...(recordedGyroFrames ? { gyroFrames: recordedGyroFrames } : {}),
        };

        if (!isIncognito) {
          const nowTs = Date.now();
          await ingestSolveIntoSrs(state.db, {
            solveId,
            timestampMs: nowTs,
            phases: analyzed.phases,
            habitFindings: analyzed.habitFindings,
            lookupIndex: state.lookupIndex,
            targetTps: state.settings.targetTps,
          });
        }
      }

      const record: SolveRecord = {
        id: solveId,
        sessionId: state.activeSessionId,
        timestamp: Date.now(),
        timeMs: durationMs,
        penalty: state.inspectionPenalty,
        scramble: state.scramble,
        isSmartCube: recordAsSmartCube,
        stm,
        tps,
        fluencyPct,
        deviceName: state.deviceName,
        crossMs,
        f2lMs,
        ollMs,
        pllMs,
        habitDriftCount,
      };

      if (!isIncognito) {
        await saveSolveWithDetail(state.db, record, detail);
      }
      if (state.settings.soundEnabled && state.settings.solveSounds) {
        playSolvedChime(true);
      }

      const [solves, nextScrambleStr] = await Promise.all([
        isIncognito
          ? Promise.resolve([record, ...state.solves])
          : listSolvesBySession(state.db, state.activeSessionId),
        generateScrambleForSession(
          activeSess,
          state.solves.length + 1,
          state.settings.crossColorMode,
        ),
      ]);
      const nextHist = nextScrambleStr
        ? [...state.scrambleHistory.slice(-29), nextScrambleStr]
        : state.scrambleHistory;
      state.gestureDetector.reset();

      const postSolveSuggestions =
        !isIncognito && detail && state.lookupIndex
          ? extractPostSolveSuggestions(detail, state.lookupIndex, {
              showRefreshSuggestions: state.settings.showRefreshSuggestions,
              showLearnSuggestions: state.settings.showLearnSuggestions,
            })
          : [];

      const nextIncognitoDetails =
        isIncognito && detail
          ? { ...state.incognitoDetails, [solveId]: detail }
          : state.incognitoDetails;

      set({
        timerPhase: 'finished',
        manualHoldReady: false,
        timerStartHostMs: null,
        elapsedMs: durationMs,
        inspectionPenalty: 'none',
        solves,
        incognitoDetails: nextIncognitoDetails,
        lastSolveDetail: detail ?? null,
        postSolveSuggestions,
        lastSolveCompletedAtMs: recordAsSmartCube ? Date.now() : null,
        lastSolveId: solveId,
        scramble: nextScrambleStr,
        scrambleHistory: nextHist,
        scrambleHistoryIdx: Math.max(0, nextHist.length - 1),
        scrambleTracker: createScrambleTracker(nextScrambleStr),
        scrambleProgressIdx: 0,
        scrambleCompleted: activeSess?.scrambleType === 'hand',
        activeSolveMoves: [],
      });

      if (!isIncognito) {
        await get().refreshSrsCounters();
      }
    } finally {
      isStoppingSolve = false;
    }
  },

  abortActiveSolve: async (reason = 'U8') => {
    const state = get();
    if (state.timerPhase !== 'solving' && state.timerPhase !== 'inspection') return;

    resetSolveClockAnchor();
    resetActiveSolveGyroFrames();
    playAbortCue(state.settings.soundEnabled);
    state.gestureDetector.reset();

    const activeSess = getActiveSession(state);
    const isIncognito = Boolean(activeSess?.incognito);

    if (state.timerPhase === 'solving' && state.settings.u8AbortMode === 'dnf') {
      const solveId = `solve-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const abortedElapsedMs =
        state.timerStartHostMs !== null
          ? Math.max(0, Math.round(performance.now() - state.timerStartHostMs))
          : Math.max(0, Math.round(state.elapsedMs));
      const record: SolveRecord = {
        id: solveId,
        sessionId: state.activeSessionId,
        timestamp: Date.now(),
        timeMs: abortedElapsedMs,
        penalty: 'dnf',
        scramble: state.scramble,
        isSmartCube: state.connectionStatus === 'connected',
        stm: null,
        tps: null,
        deviceName: state.deviceName,
        habitDriftCount: 0,
      };
      if (isIncognito) {
        set({ solves: [record, ...state.solves] });
      } else {
        await saveSolveWithDetail(state.db, record);
        const solves = await listSolvesBySession(state.db, state.activeSessionId);
        set({ solves });
      }
    }

    const nextScrambleStr = await generateScrambleForSession(
      activeSess,
      state.solves.length,
      state.settings.crossColorMode,
    );
    const nextHist = nextScrambleStr
      ? [...state.scrambleHistory.slice(-29), nextScrambleStr]
      : state.scrambleHistory;

    set({
      timerPhase: 'idle',
      manualHoldReady: false,
      timerStartHostMs: null,
      elapsedMs: 0,
      inspectionElapsedSec: 0,
      inspectionRemainingSec: 15,
      inspectionPenalty: 'none',
      activeSolveMoves: [],
      scramble: nextScrambleStr,
      scrambleHistory: nextHist,
      scrambleHistoryIdx: Math.max(0, nextHist.length - 1),
      scrambleTracker: createScrambleTracker(nextScrambleStr),
      scrambleProgressIdx: 0,
      scrambleCompleted: activeSess?.scrambleType === 'hand',
    });

    get().showToast(
      state.settings.u8AbortMode === 'dnf'
        ? `${reason} → Đã ngắt & lưu DNF`
        : `${reason} → Đã ngắt lượt giải (không lưu)`,
      'danger',
    );
  },

  updateElapsedMs: (elapsedMs) => set({ elapsedMs }),
  setInspectionRemainingSec: (inspectionRemainingSec) => set({ inspectionRemainingSec }),
  setInspectionProgress: (inspectionElapsedSec, inspectionPenalty) =>
    set({
      inspectionElapsedSec,
      inspectionRemainingSec: Math.max(0, 15 - inspectionElapsedSec),
      inspectionPenalty,
    }),

  dismissTopSuggestion: () => {
    set((s) => ({ postSolveSuggestions: s.postSolveSuggestions.slice(1) }));
  },

  clearSuggestions: () => set({ postSolveSuggestions: [] }),

  starFlaggedCase: async (finding) => {
    await toggleStarDirection(get().db, finding.caseId, finding.direction, true);
    get().showToast(`Đã gắn sao (*) ${finding.caseId} [${finding.direction}]`, 'optimal');
  },
});
