import {
  createScrambleTracker,
  deriveSessionScrambleSeed,
} from '../../modules/cube-engine';
import { buildCaseLookupIndex, loadCoreSubsets } from '../../modules/alg-catalog';
import { GestureDetector } from '../../modules/gesture-engine';
import { buildSmartSrsReport, syncSolveHistoryToSrs } from '../../modules/srs-training';
import {
  DEFAULT_APP_SETTINGS,
  clearSessionSolves as clearSessionSolvesInDb,
  deleteSessionWithSolves,
  deleteSolve,
  deleteSolvesBulk,
  ensureDefaultSession,
  getSettings,
  getTrainerDb,
  listSolvesBySession,
  updateSolvePenalty,
  type SessionRecord,
} from '../../modules/storage-backup';
import {
  buildPlaygroundReconcilePatch,
  buildScrambleHistorySnapshot,
  consumeStoppingSolveOverturn,
  getActiveSession,
  persistSessionScrambleCursor,
  readSessionScrambleCursor,
  resetActiveSolveGyroFrames,
  resetSolveClockAnchor,
  resolveSeededScrambleAt,
  type AppSliceCreator,
  type SessionSlice,
} from './shared';

export const createSessionSlice: AppSliceCreator<SessionSlice> = (set, get) => ({
  initialized: false,
  db: getTrainerDb(),
  coreCases: [],
  lookupIndex: null,
  sessions: [],
  activeSessionId: DEFAULT_APP_SETTINGS.activeSessionId,
  solves: [],
  incognitoDetails: {},
  habitQueueCount: 0,
  dueSrsCount: 0,
  selectedSolveId: null,
  selectedSolveDetail: null,

  init: async (customDb) => {
    const db = customDb ?? get().db;
    const [session, settings, coreCases] = await Promise.all([
      ensureDefaultSession(db),
      getSettings(db),
      loadCoreSubsets(),
    ]);
    const sessions = await db.sessions.orderBy('createdAt').toArray();
    const activeSessionId = sessions.some((s) => s.id === settings.activeSessionId)
      ? settings.activeSessionId
      : session.id;
    const activeSess = sessions.find((s) => s.id === activeSessionId) ?? session;
    const solves = activeSess.incognito ? [] : await listSolvesBySession(db, activeSessionId);
    const { cursorIndex, frontierIndex, cachedScrambles } = readSessionScrambleCursor(activeSess);
    const scramble = await resolveSeededScrambleAt({
      session: activeSess,
      index: cursorIndex,
      crossColorMode: settings.crossColorMode,
      cachedScrambles,
    });
    const nextCache: Record<number, string> = scramble
      ? { ...cachedScrambles, [cursorIndex]: scramble }
      : { ...cachedScrambles };
    const persistedSess =
      (await persistSessionScrambleCursor(db, activeSess, cursorIndex, frontierIndex, nextCache)) ??
      activeSess;
    const nextSessions = sessions.map((s) => (s.id === persistedSess.id ? persistedSess : s));
    const tracker = createScrambleTracker(scramble);
    const lookupIndex = buildCaseLookupIndex(coreCases);
    const detector = new GestureDetector(settings.gestureConfig);

    resetSolveClockAnchor();
    resetActiveSolveGyroFrames();
    consumeStoppingSolveOverturn();

    set({
      db,
      initialized: true,
      settings,
      sessions: nextSessions,
      activeSessionId,
      solves,
      timerPhase: 'idle',
      manualHoldReady: false,
      timerStartHostMs: null,
      elapsedMs: 0,
      inspectionElapsedSec: 0,
      inspectionRemainingSec: 15,
      inspectionPenalty: 'none',
      activeSolveIsSmartCube: false,
      activeSolveMoves: [],
      lastSolveId: null,
      lastSolveDetail: null,
      lastSolveCompletedAtMs: null,
      postSolveSuggestions: [],
      scramble,
      scrambleHistory: buildScrambleHistorySnapshot(nextCache, frontierIndex),
      scrambleHistoryIdx: cursorIndex,
      scrambleFrontierIdx: frontierIndex,
      scrambleStreamCache: nextCache,
      scrambleTracker: tracker,
      scrambleProgressIdx: 0,
      scrambleCompleted: persistedSess.scrambleType === 'hand',
      coreCases,
      lookupIndex,
      gestureDetector: detector,
    });

    await syncSolveHistoryToSrs(db, lookupIndex, settings.targetTps);
    await get().refreshSrsCounters();
  },

  selectSession: async (sessionId) => {
    const state = get();
    const db = state.db;
    const targetSess = state.sessions.find((s) => s.id === sessionId);
    const solves = targetSess?.incognito ? [] : await listSolvesBySession(db, sessionId);
    const { cursorIndex, frontierIndex, cachedScrambles } = readSessionScrambleCursor(targetSess);
    const scramble = await resolveSeededScrambleAt({
      session: targetSess,
      index: cursorIndex,
      crossColorMode: state.settings.crossColorMode,
      cachedScrambles,
    });
    const nextCache: Record<number, string> = scramble
      ? { ...cachedScrambles, [cursorIndex]: scramble }
      : { ...cachedScrambles };
    const persistedSess = targetSess
      ? ((await persistSessionScrambleCursor(
          db,
          targetSess,
          cursorIndex,
          frontierIndex,
          nextCache,
        )) ?? targetSess)
      : undefined;
    await state.saveSettingsPatch({ activeSessionId: sessionId });
    const live = get();
    const nextSessions = persistedSess
      ? live.sessions.map((s) => (s.id === persistedSess.id ? persistedSess : s))
      : live.sessions;
    const reconciled = buildPlaygroundReconcilePatch({
      scramble,
      baseTracker: createScrambleTracker(scramble),
      facelets: live.facelets,
      activeSess: persistedSess ?? targetSess,
      settings: live.settings,
      connectionStatus: live.connectionStatus,
      timerPhase: 'idle',
      manualHoldReady: false,
    });
    set({
      sessions: nextSessions,
      activeSessionId: sessionId,
      solves,
      incognitoDetails: {},
      lastSolveDetail: null,
      selectedSolveId: null,
      selectedSolveDetail: null,
      postSolveSuggestions: [],
      scramble,
      scrambleHistory: buildScrambleHistorySnapshot(nextCache, frontierIndex),
      scrambleHistoryIdx: cursorIndex,
      scrambleFrontierIdx: frontierIndex,
      scrambleStreamCache: nextCache,
      scrambleTracker: reconciled.scrambleTracker,
      scrambleProgressIdx: reconciled.scrambleProgressIdx,
      scrambleCompleted: reconciled.scrambleCompleted,
      timerPhase: reconciled.timerPhase,
      manualHoldReady: false,
    });
  },

  createSession: async (name, options) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const db = get().db;
    const newId = `sess-${Date.now()}`;
    const created: SessionRecord = {
      id: newId,
      name: trimmed.slice(0, 20),
      createdAt: Date.now(),
      inspectionEnabled: options?.inspectionEnabled ?? get().settings.inspectionEnabled,
      incognito: Boolean(options?.incognito),
      scrambleType: options?.scrambleType ?? 'random',
      scramblePreset: options?.scramblePreset ?? 'wca',
      customScrambles: options?.customScrambles,
      scrambleSeed: deriveSessionScrambleSeed(newId),
    };
    await db.sessions.put(created);
    const sessions = await db.sessions.orderBy('createdAt').toArray();
    set({ sessions });
    await get().selectSession(created.id);
    get().showToast(
      created.incognito
        ? `Đã tạo session ẩn danh "${created.name}"`
        : `Đã tạo session "${created.name}"`,
      'optimal',
    );
  },

  removeSession: async (sessionId) => {
    const state = get();
    if (state.sessions.length <= 1) {
      state.showToast('Cần giữ lại ít nhất 1 session.', 'warning');
      return;
    }
    await deleteSessionWithSolves(state.db, sessionId);
    const sessions = await state.db.sessions.orderBy('createdAt').toArray();
    set({ sessions });
    if (state.activeSessionId === sessionId && sessions[0]) {
      await get().selectSession(sessions[0].id);
    }
    get().showToast('Đã xóa session', 'info');
  },

  clearSessionSolves: async (sessionId) => {
    const state = get();
    const targetId = sessionId ?? state.activeSessionId;
    const targetSess = state.sessions.find((s) => s.id === targetId);
    const isActive = targetId === state.activeSessionId;

    const dbDeleted = await clearSessionSolvesInDb(state.db, targetId);
    const ephemeralCount = isActive && targetSess?.incognito ? state.solves.length : 0;
    const totalCleared = Math.max(dbDeleted, ephemeralCount);

    if (isActive) {
      set({
        solves: [],
        incognitoDetails: {},
        lastSolveDetail: null,
        lastSolveId: null,
        selectedSolveId: null,
        selectedSolveDetail: null,
        postSolveSuggestions: [],
        elapsedMs: state.timerPhase === 'solving' ? state.elapsedMs : 0,
        timerPhase: state.timerPhase === 'finished' ? 'idle' : state.timerPhase,
      });
    }

    state.showToast(
      totalCleared > 0
        ? `Đã xóa toàn bộ ${totalCleared} lượt giải trong "${targetSess?.name ?? 'session'}"`
        : 'Session hiện chưa có lượt giải nào.',
      'info',
    );
    return totalCleared;
  },

  setSessionIncognito: async (sessionId, incognito) => {
    const state = get();
    const targetSess = state.sessions.find((s) => s.id === sessionId);
    if (!targetSess || Boolean(targetSess.incognito) === incognito) return;

    const updatedSess: SessionRecord = {
      ...targetSess,
      incognito,
    };
    await state.db.sessions.put(updatedSess);
    const sessions = state.sessions.map((s) => (s.id === sessionId ? updatedSess : s));

    if (sessionId === state.activeSessionId) {
      const solves = incognito ? [] : await listSolvesBySession(state.db, sessionId);
      set({
        sessions,
        solves,
        incognitoDetails: {},
        lastSolveDetail: null,
        selectedSolveId: null,
        selectedSolveDetail: null,
        postSolveSuggestions: [],
      });
    } else {
      set({ sessions });
    }

    state.showToast(
      incognito
        ? `Đã bật Ẩn danh cho "${updatedSess.name}" — không tính vào lịch sử & SRS`
        : `Đã tắt Ẩn danh cho "${updatedSess.name}"`,
      'info',
    );
  },

  toggleSolvePenalty: async (solveId, penalty) => {
    const state = get();
    const activeSess = getActiveSession(state);
    if (activeSess?.incognito && state.solves.some((s) => s.id === solveId)) {
      set({
        solves: state.solves.map((s) => (s.id === solveId ? { ...s, penalty } : s)),
      });
      return;
    }
    const db = state.db;
    await updateSolvePenalty(db, solveId, penalty);
    const solves = await listSolvesBySession(db, state.activeSessionId);
    set({ solves });
  },

  removeSolve: async (solveId) => {
    const state = get();
    const activeSess = getActiveSession(state);
    if (activeSess?.incognito && state.solves.some((s) => s.id === solveId)) {
      const nextDetails = { ...state.incognitoDetails };
      delete nextDetails[solveId];
      set({
        solves: state.solves.filter((s) => s.id !== solveId),
        incognitoDetails: nextDetails,
        selectedSolveId: state.selectedSolveId === solveId ? null : state.selectedSolveId,
        selectedSolveDetail: state.selectedSolveId === solveId ? null : state.selectedSolveDetail,
      });
      return;
    }
    const db = state.db;
    await deleteSolve(db, solveId);
    const solves = await listSolvesBySession(db, state.activeSessionId);
    set({
      solves,
      selectedSolveId: state.selectedSolveId === solveId ? null : state.selectedSolveId,
      selectedSolveDetail: state.selectedSolveId === solveId ? null : state.selectedSolveDetail,
    });
  },

  removeSolvesBulk: async (solveIds) => {
    const state = get();
    const activeSess = getActiveSession(state);
    if (activeSess?.incognito) {
      const delSet = new Set(solveIds);
      const nextDetails = { ...state.incognitoDetails };
      for (const id of solveIds) delete nextDetails[id];
      set({
        solves: state.solves.filter((s) => !delSet.has(s.id)),
        incognitoDetails: nextDetails,
      });
      return;
    }
    const db = state.db;
    await deleteSolvesBulk(db, solveIds);
    const solves = await listSolvesBySession(db, state.activeSessionId);
    set({ solves });
  },

  openSolveDetail: async (solveId) => {
    if (!solveId) {
      set({ selectedSolveId: null, selectedSolveDetail: null });
      return;
    }
    const state = get();
    const memDetail = state.incognitoDetails[solveId];
    const detail = memDetail ?? (await state.db.solveDetails.get(solveId)) ?? null;
    set({ selectedSolveId: solveId, selectedSolveDetail: detail });
  },

  refreshSrsCounters: async () => {
    const state = get();
    if (!state.db.isOpen()) return;
    try {
      const cards = await state.db.srsCards.toArray();
      const report = buildSmartSrsReport(cards, {
        targetTps: state.settings.targetTps,
        nowMs: Date.now(),
      });
      const habitQueueCount = cards.filter((c) => c.habitFlagged).length;
      const dueSrsCount = report.recommendations.length;
      set({ habitQueueCount, dueSrsCount });
    } catch (err) {
      if (err instanceof Error && err.name === 'DatabaseClosedError') return;
      throw err;
    }
  },
});
