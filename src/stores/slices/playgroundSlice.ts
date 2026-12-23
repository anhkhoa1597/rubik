import {
  createScrambleTracker,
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
  buildScrambleHistorySnapshot,
  consumeStoppingSolveOverturn,
  getActiveSession,
  hasOverturnDuringStop,
  markStoppingSolveStarted,
  persistSessionScrambleCursor,
  pushActiveSolveGyroFrame,
  readSessionScrambleCursor,
  resetActiveSolveGyroFrames,
  resetSolveClockAnchor,
  resolveSeededScrambleAt,
  snapshotActiveSolveGyroFrames,
  type AppSliceCreator,
  type PlaygroundSlice,
} from './shared';

let isStoppingSolve = false;
let scrambleNavReqSeq = 0;

export const createPlaygroundSlice: AppSliceCreator<PlaygroundSlice> = (set, get) => ({
  scramble: '',
  scrambleHistory: [],
  scrambleHistoryIdx: 0,
  scrambleFrontierIdx: 0,
  scrambleStreamCache: {},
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
    consumeStoppingSolveOverturn();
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
    const reqId = ++scrambleNavReqSeq;
    const state = get();
    const activeSess = getActiveSession(state);
    const nextIdx = state.scrambleHistoryIdx + 1;
    const nextFrontier = Math.max(state.scrambleFrontierIdx, nextIdx);

    const nextStr = await resolveSeededScrambleAt({
      session: activeSess,
      index: nextIdx,
      crossColorMode: state.settings.crossColorMode,
      cachedScrambles: state.scrambleStreamCache,
    });
    if (reqId !== scrambleNavReqSeq) return;

    const live = get();
    const liveSess = getActiveSession(live);
    live.gestureDetector.reset();
    const nextCache: Record<number, string> = nextStr
      ? { ...live.scrambleStreamCache, [nextIdx]: nextStr }
      : { ...live.scrambleStreamCache };
    const persistedSess = await persistSessionScrambleCursor(
      live.db,
      liveSess,
      nextIdx,
      nextFrontier,
      nextCache,
    );
    const finalLive = get();
    const nextSessions = persistedSess
      ? finalLive.sessions.map((s) => (s.id === persistedSess.id ? persistedSess : s))
      : finalLive.sessions;
    const reconciled = buildPlaygroundReconcilePatch({
      scramble: nextStr,
      baseTracker: createScrambleTracker(nextStr),
      facelets: finalLive.facelets,
      activeSess: persistedSess ?? liveSess,
      settings: finalLive.settings,
      connectionStatus: finalLive.connectionStatus,
      timerPhase: 'idle',
      manualHoldReady: false,
    });
    set({
      sessions: nextSessions,
      scramble: nextStr,
      scrambleHistory: buildScrambleHistorySnapshot(nextCache, nextFrontier),
      scrambleHistoryIdx: nextIdx,
      scrambleFrontierIdx: nextFrontier,
      scrambleStreamCache: nextCache,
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
    if (state.scrambleHistoryIdx <= 0) return;
    const reqId = ++scrambleNavReqSeq;
    const prevIdx = state.scrambleHistoryIdx - 1;
    const activeSess = getActiveSession(state);
    const cachedPrev = state.scrambleStreamCache[prevIdx];

    if (cachedPrev !== undefined || activeSess?.scrambleType === 'hand') {
      const prevStr = activeSess?.scrambleType === 'hand' ? '' : cachedPrev!;
      state.gestureDetector.reset();
      const reconciled = buildPlaygroundReconcilePatch({
        scramble: prevStr,
        baseTracker: createScrambleTracker(prevStr),
        facelets: state.facelets,
        activeSess,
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
      void persistSessionScrambleCursor(
        state.db,
        activeSess,
        prevIdx,
        state.scrambleFrontierIdx,
        state.scrambleStreamCache,
      ).then((persistedSess) => {
        if (!persistedSess) return;
        set((curr) => ({
          sessions: curr.sessions.map((s) => (s.id === persistedSess.id ? persistedSess : s)),
        }));
      });
      return;
    }

    // Stepped further back than the persisted 64-entry cache after reload:
    // regenerate deterministically from the session's fixed seed at `prevIdx`!
    set({ scrambleHistoryIdx: prevIdx });
    void resolveSeededScrambleAt({
      session: activeSess,
      index: prevIdx,
      crossColorMode: state.settings.crossColorMode,
    }).then(async (prevStr) => {
      if (reqId !== scrambleNavReqSeq) return;
      const live = get();
      const liveSess = getActiveSession(live);
      live.gestureDetector.reset();
      const nextCache: Record<number, string> = prevStr
        ? { ...live.scrambleStreamCache, [prevIdx]: prevStr }
        : { ...live.scrambleStreamCache };
      const persistedSess = await persistSessionScrambleCursor(
        live.db,
        liveSess,
        prevIdx,
        live.scrambleFrontierIdx,
        nextCache,
      );
      const finalLive = get();
      const nextSessions = persistedSess
        ? finalLive.sessions.map((s) => (s.id === persistedSess.id ? persistedSess : s))
        : finalLive.sessions;
      const reconciled = buildPlaygroundReconcilePatch({
        scramble: prevStr,
        baseTracker: createScrambleTracker(prevStr),
        facelets: finalLive.facelets,
        activeSess: persistedSess ?? liveSess,
        settings: finalLive.settings,
        connectionStatus: finalLive.connectionStatus,
        timerPhase: 'idle',
        manualHoldReady: false,
      });
      set({
        sessions: nextSessions,
        scramble: prevStr,
        scrambleHistory: buildScrambleHistorySnapshot(nextCache, finalLive.scrambleFrontierIdx),
        scrambleHistoryIdx: prevIdx,
        scrambleStreamCache: nextCache,
        scrambleTracker: reconciled.scrambleTracker,
        scrambleProgressIdx: reconciled.scrambleProgressIdx,
        scrambleCompleted: reconciled.scrambleCompleted,
        timerPhase: reconciled.timerPhase,
        manualHoldReady: false,
        activeSolveMoves: [],
      });
    });
  },

  setScramble: (scramble) => {
    const state = get();
    const activeSess = getActiveSession(state);
    const targetIdx = state.scrambleHistoryIdx;
    const nextCache: Record<number, string> = scramble
      ? { ...state.scrambleStreamCache, [targetIdx]: scramble }
      : { ...state.scrambleStreamCache };
    const reconciled = buildPlaygroundReconcilePatch({
      scramble,
      baseTracker: createScrambleTracker(scramble),
      facelets: state.facelets,
      activeSess,
      settings: state.settings,
      connectionStatus: state.connectionStatus,
      timerPhase: 'idle',
      manualHoldReady: false,
    });
    set({
      scramble,
      scrambleHistory: buildScrambleHistorySnapshot(nextCache, state.scrambleFrontierIdx),
      scrambleHistoryIdx: targetIdx,
      scrambleStreamCache: nextCache,
      scrambleTracker: reconciled.scrambleTracker,
      scrambleProgressIdx: reconciled.scrambleProgressIdx,
      scrambleCompleted: reconciled.scrambleCompleted,
      timerPhase: reconciled.timerPhase,
      manualHoldReady: false,
    });
    void persistSessionScrambleCursor(
      state.db,
      activeSess,
      targetIdx,
      state.scrambleFrontierIdx,
      nextCache,
    ).then((persistedSess) => {
      if (!persistedSess) return;
      set((curr) => ({
        sessions: curr.sessions.map((s) => (s.id === persistedSess.id ? persistedSess : s)),
      }));
    });
  },

  setSessionScramblePreset: async (preset) => {
    const reqId = ++scrambleNavReqSeq;
    const state = get();
    const activeSess = getActiveSession(state);
    if (!activeSess) return;

    const updatedSess: SessionRecord = {
      ...activeSess,
      scrambleType: 'random',
      scramblePreset: preset,
    };
    const { cursorIndex, frontierIndex, cachedScrambles } = readSessionScrambleCursor(updatedSess);
    const nextScrambleStr = await resolveSeededScrambleAt({
      session: updatedSess,
      index: cursorIndex,
      crossColorMode: state.settings.crossColorMode,
      cachedScrambles,
    });
    if (reqId !== scrambleNavReqSeq) return;

    const nextCache: Record<number, string> = nextScrambleStr
      ? { ...cachedScrambles, [cursorIndex]: nextScrambleStr }
      : { ...cachedScrambles };
    const persistedSess =
      (await persistSessionScrambleCursor(
        state.db,
        updatedSess,
        cursorIndex,
        frontierIndex,
        nextCache,
      )) ?? updatedSess;
    const sessions = await state.db.sessions.orderBy('createdAt').toArray();
    const live = get();
    live.gestureDetector.reset();
    const reconciled = buildPlaygroundReconcilePatch({
      scramble: nextScrambleStr,
      baseTracker: createScrambleTracker(nextScrambleStr),
      facelets: live.facelets,
      activeSess: persistedSess,
      settings: live.settings,
      connectionStatus: live.connectionStatus,
      timerPhase: 'idle',
      manualHoldReady: false,
    });
    set({
      sessions,
      scramble: nextScrambleStr,
      scrambleHistory: buildScrambleHistorySnapshot(nextCache, frontierIndex),
      scrambleHistoryIdx: cursorIndex,
      scrambleFrontierIdx: frontierIndex,
      scrambleStreamCache: nextCache,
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
    const solveFinishedAtMs = Date.now();
    if (isSmartCube) {
      markStoppingSolveStarted(solveFinishedAtMs);
    }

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
          gyroFrames: recordedGyroFrames,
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

      const overturnedBeforeSave = hasOverturnDuringStop();
      const initialPenalty =
        state.inspectionPenalty === 'none' &&
        recordAsSmartCube &&
        state.settings.autoPenalizeOverturns &&
        overturnedBeforeSave
          ? '+2'
          : state.inspectionPenalty;

      const record: SolveRecord = {
        id: solveId,
        sessionId: state.activeSessionId,
        timestamp: Date.now(),
        timeMs: durationMs,
        penalty: initialPenalty,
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

      // Always advance to the next scramble AFTER the highest reached frontier (`frontier + 1`),
      // even if the user had navigated left (`<`) to re-solve an older scramble!
      const nextFrontierIdx = state.scrambleFrontierIdx + 1;

      const [solves, nextScrambleStr] = await Promise.all([
        isIncognito
          ? Promise.resolve([record, ...state.solves])
          : listSolvesBySession(state.db, state.activeSessionId),
        resolveSeededScrambleAt({
          session: activeSess,
          index: nextFrontierIdx,
          crossColorMode: state.settings.crossColorMode,
          bypassSessionCache: true,
        }),
      ]);
      const nextCache: Record<number, string> = nextScrambleStr
        ? { ...state.scrambleStreamCache, [nextFrontierIdx]: nextScrambleStr }
        : { ...state.scrambleStreamCache };
      const persistedSess = await persistSessionScrambleCursor(
        state.db,
        activeSess,
        nextFrontierIdx,
        nextFrontierIdx,
        nextCache,
      );
      const liveAfterSave = get();
      const nextSessions = persistedSess
        ? liveAfterSave.sessions.map((s) => (s.id === persistedSess.id ? persistedSess : s))
        : liveAfterSave.sessions;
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

      const overturnedLate = consumeStoppingSolveOverturn();
      const applyLateOverturnPlus2 =
        overturnedLate &&
        initialPenalty === 'none' &&
        recordAsSmartCube &&
        state.settings.autoPenalizeOverturns;
      const finalSolves = applyLateOverturnPlus2
        ? solves.map((s) => (s.id === solveId ? { ...s, penalty: '+2' as const } : s))
        : solves;

      set({
        sessions: nextSessions,
        timerPhase: 'finished',
        manualHoldReady: false,
        timerStartHostMs: null,
        elapsedMs: durationMs,
        inspectionPenalty: 'none',
        solves: finalSolves,
        incognitoDetails: nextIncognitoDetails,
        lastSolveDetail: detail ?? null,
        postSolveSuggestions,
        lastSolveCompletedAtMs: recordAsSmartCube ? solveFinishedAtMs : null,
        lastSolveId: solveId,
        scramble: nextScrambleStr,
        scrambleHistory: buildScrambleHistorySnapshot(nextCache, nextFrontierIdx),
        scrambleHistoryIdx: nextFrontierIdx,
        scrambleFrontierIdx: nextFrontierIdx,
        scrambleStreamCache: nextCache,
        scrambleTracker: createScrambleTracker(nextScrambleStr),
        scrambleProgressIdx: 0,
        scrambleCompleted: activeSess?.scrambleType === 'hand',
        activeSolveMoves: [],
      });

      if (applyLateOverturnPlus2 && !isIncognito) {
        await get().toggleSolvePenalty(solveId, '+2');
      }

      if (!isIncognito) {
        await get().refreshSrsCounters();
      }
    } finally {
      consumeStoppingSolveOverturn();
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

    const savedAsDnf = state.timerPhase === 'solving' && state.settings.u8AbortMode === 'dnf';
    if (savedAsDnf) {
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

    // Only advance the scramble frontier if a DNF solve was actually recorded;
    // cancelled solves keep the exact current scramble so the user can retry it!
    const nextCursorIdx = savedAsDnf ? state.scrambleFrontierIdx + 1 : state.scrambleHistoryIdx;
    const nextFrontierIdx = savedAsDnf ? nextCursorIdx : state.scrambleFrontierIdx;
    const nextScrambleStr = savedAsDnf
      ? await resolveSeededScrambleAt({
          session: activeSess,
          index: nextCursorIdx,
          crossColorMode: state.settings.crossColorMode,
          bypassSessionCache: true,
        })
      : state.scramble;
    const nextCache: Record<number, string> = nextScrambleStr
      ? { ...state.scrambleStreamCache, [nextCursorIdx]: nextScrambleStr }
      : { ...state.scrambleStreamCache };
    const persistedSess = savedAsDnf
      ? await persistSessionScrambleCursor(
          state.db,
          activeSess,
          nextCursorIdx,
          nextFrontierIdx,
          nextCache,
        )
      : undefined;
    const liveAfterAbort = get();
    const nextSessions = persistedSess
      ? liveAfterAbort.sessions.map((s) => (s.id === persistedSess.id ? persistedSess : s))
      : liveAfterAbort.sessions;

    set({
      sessions: nextSessions,
      timerPhase: 'idle',
      manualHoldReady: false,
      timerStartHostMs: null,
      elapsedMs: 0,
      inspectionElapsedSec: 0,
      inspectionRemainingSec: 15,
      inspectionPenalty: 'none',
      activeSolveMoves: [],
      scramble: nextScrambleStr,
      scrambleHistory: buildScrambleHistorySnapshot(nextCache, nextFrontierIdx),
      scrambleHistoryIdx: nextCursorIdx,
      scrambleFrontierIdx: nextFrontierIdx,
      scrambleStreamCache: nextCache,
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
