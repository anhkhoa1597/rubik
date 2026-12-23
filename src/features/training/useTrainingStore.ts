import { create } from 'zustand';
import {
  isSolved,
  mapMoveZ2,
  relabelFaceletsZ2,
  type DirectionId,
} from '../../modules/cube-engine';
import {
  buildCaseLookupIndex,
  loadAllSubsets,
  type CatalogCase,
  type CfopSubset,
} from '../../modules/alg-catalog';
import {
  DrillSequenceTracker,
  RATING_LABELS,
  TrainingRepController,
  applyRepToSrsCard,
  buildSmartSrsReport,
  buildTrainingDeck,
  buildTrainingDeckFromIds,
  computeAutoRating,
  createInitialSrsCard,
  formatIntervalLabel,
  pickNextQueuePosition,
  pickScrambleIndex,
  syncSolveHistoryToSrs,
  type DeckFilter,
  type DrillProgressSnapshot,
  type FsrsRatingNumber,
  type RepControllerState,
  type SmartSrsEvaluation,
  type SmartSrsReport,
  type TrainingDeckItem,
  type TrainingMode,
  type TrainingQueueMode,
} from '../../modules/srs-training';
import {
  deleteTrainingDeck as deleteTrainingDeckRecord,
  listTrainingDecks,
  saveTrainingDeck as saveTrainingDeckRecord,
  snoozeSrsCard as snoozeSrsCardRecord,
  toggleStarDirection,
  type AlgPreferenceRecord,
  type SrsCardRecord,
  type SrsStage,
  type TrainingDeckRecord,
} from '../../modules/storage-backup';
import { useAppStore, type AppRoute } from '../../stores/useAppStore';

export type TrainingHubTab = 'srs' | 'decks' | 'quick';

export interface DrillRepEntry {
  id: string;
  repNumber: number;
  directionalId: string;
  totalMs: number;
  recognitionMs: number;
  executionMs: number;
  actualStm: number;
  tps: number;
  matchedSavedAlg: boolean;
  rating: FsrsRatingNumber;
  timestampMs: number;
}

export interface DrillFeedbackSummary {
  repNumber: number;
  totalMs: number;
  recognitionMs: number;
  executionMs: number;
  actualStm: number;
  tps: number;
  matchedSavedAlg: boolean;
  rating: FsrsRatingNumber;
  nextIntervalLabel: string;
}

export interface RepOutcomeSummary {
  rating: FsrsRatingNumber;
  nextIntervalLabel: string;
  promotedTo: SrsStage | null;
  clearedHabitFlag: boolean;
  cardSnapshotBeforeRep: SrsCardRecord;
}

export interface TrainingSessionStats {
  totalReps: number;
  matchedCount: number;
  totalRecogMs: number;
  totalExecMs: number;
}

const EMPTY_SESSION_STATS: TrainingSessionStats = {
  totalReps: 0,
  matchedCount: 0,
  totalRecogMs: 0,
  totalExecMs: 0,
};

interface TrainingStoreState {
  loading: boolean;
  rescanningHistory: boolean;
  allCases: CatalogCase[];
  prefs: AlgPreferenceRecord[];
  srsCards: SrsCardRecord[];
  trainingDecks: TrainingDeckRecord[];
  smartSrsReport: SmartSrsReport | null;
  analyzedSolvesCount: number;

  // Hub tab & deck configuration
  activeHubTab: TrainingHubTab;
  hubTabManualOverride: boolean;
  filter: DeckFilter;
  mode: TrainingMode;
  queueMode: TrainingQueueMode;
  drillCount: number;
  strictAlgMode: boolean;

  // Active session
  sessionActive: boolean;
  returnRouteOnExit: AppRoute | null;
  activeCustomDeckId: string | null;
  activeCustomDeckName: string | null;
  deck: TrainingDeckItem[];
  currentIndex: number;
  loopRound: number;
  drillRepIndex: number;
  drillRepsByCase: Record<string, DrillRepEntry[]>;
  lastDrillFeedback: DrillFeedbackSummary | null;
  sessionComplete: boolean;
  sessionStats: TrainingSessionStats;
  scrambleCounters: Record<string, number>;
  controller: TrainingRepController | null;
  drillTracker: DrillSequenceTracker | null;
  drillProgress: DrillProgressSnapshot | null;
  repState: RepControllerState | null;
  showHint: boolean;
  lastOutcome: RepOutcomeSummary | null;
  completedRepsCount: number;

  // Actions
  hydrate: () => Promise<void>;
  setActiveHubTab: (tab: TrainingHubTab) => void;
  rescanSolveHistory: () => Promise<void>;
  snoozeSrsCase: (directionalId: string, days?: number) => Promise<void>;
  practiceSmartSrsCase: (evaluation: SmartSrsEvaluation) => void;
  startSmartSrsSubset: (directionalIds: readonly string[], title?: string) => void;
  setFilter: (patch: Partial<DeckFilter>) => void;
  setMode: (mode: TrainingMode) => void;
  setQueueMode: (queueMode: TrainingQueueMode) => void;
  setLiveQueueMode: (queueMode: TrainingQueueMode) => void;
  setLiveTrainingMode: (mode: TrainingMode) => void;
  setDrillCount: (count: number) => void;
  setStrictAlgMode: (strict: boolean) => void;
  saveCustomDeck: (deck: TrainingDeckRecord) => Promise<TrainingDeckRecord>;
  deleteCustomDeck: (deckId: string) => Promise<void>;
  startCustomDeck: (
    deckId: string,
    overrideQueueMode?: TrainingQueueMode,
    overrideDrillCount?: number,
  ) => Promise<void>;
  startSession: (overrideFilter?: Partial<DeckFilter>, overrideMode?: TrainingMode) => Promise<void>;
  startDirectDeck: (
    items: TrainingDeckItem[],
    mode?: TrainingMode,
    options?: {
      queueMode?: TrainingQueueMode;
      drillCount?: number;
      customDeckId?: string | null;
      customDeckName?: string | null;
      returnRouteOnExit?: AppRoute | null;
    },
  ) => void;
  restartSession: () => void;
  exitSession: () => void;
  startCurrentRep: (advanceScramble?: boolean) => void;
  cycleScramble: () => void;
  selectCaseIndex: (index: number) => void;
  clearDrillReps: (directionalId?: string) => void;
  nextCase: () => void;
  skipToNextCase: () => void;
  repeatCase: () => void;
  retrySetup: () => void;
  skipSetup: () => void;
  toggleHint: () => void;
  toggleCurrentStar: () => Promise<void>;
  switchMode: () => void;
  overrideRating: (rating: FsrsRatingNumber) => Promise<void>;
  /** Accepts a move & facelets already in CFOP canonical frame (U=top LL, D=bottom cross, F=green). */
  processCubeMove: (moveStr: string, facelets: string, timestampMs: number) => Promise<void>;
  /** Accepts a raw physical GAN i4 move & facelets (White=U) and maps via z2 into White-bottom / Yellow-top / Green-front CFOP frame. */
  processPhysicalCubeMove: (
    rawMoveStr: string,
    rawFacelets: string,
    timestampMs: number,
    cubeTimestampMs?: number | null,
  ) => Promise<void>;
  /** Reconciles an authoritative BLE FACELETS snapshot during active execution (e.g. dropped final M/S/E move). */
  reconcileAuthoritativeFacelets: (rawFacelets: string, timestampMs: number) => Promise<void>;
}

let drillClockAnchor: { hostMs: number; cubeMs: number } | null = null;
let lastDrillResolvedTs: number | null = null;

function resolveDrillMoveTimestampMs(
  hostMs: number,
  cubeTimestampMs?: number | null,
): number {
  let resolved = hostMs;
  if (cubeTimestampMs != null && Number.isFinite(cubeTimestampMs)) {
    if (!drillClockAnchor || Math.abs(hostMs - drillClockAnchor.hostMs) > 60_000) {
      drillClockAnchor = { hostMs, cubeMs: cubeTimestampMs };
      resolved = hostMs;
    } else {
      const deltaCube = cubeTimestampMs - drillClockAnchor.cubeMs;
      if (deltaCube >= 0 && deltaCube <= 600_000) {
        resolved = drillClockAnchor.hostMs + deltaCube;
      } else {
        drillClockAnchor = { hostMs, cubeMs: cubeTimestampMs };
        resolved = hostMs;
      }
    }
  } else if (lastDrillResolvedTs !== null && resolved < lastDrillResolvedTs) {
    resolved = lastDrillResolvedTs + 1;
  }
  if (lastDrillResolvedTs !== null && resolved < lastDrillResolvedTs) {
    resolved = lastDrillResolvedTs;
  }
  lastDrillResolvedTs = resolved;
  return resolved;
}

function resetDrillClockAnchor(): void {
  drillClockAnchor = null;
  lastDrillResolvedTs = null;
}

function resolveEffectiveStage(item: TrainingDeckItem, mode: TrainingMode): SrsStage {
  if (mode === 'learn') return 'learn';
  if (mode === 'drill') return 'review';
  return item.stage === 'new' ? 'learn' : item.stage;
}

function clampDrillCount(count: number): number {
  if (!Number.isFinite(count)) return 3;
  return Math.max(1, Math.min(50, Math.round(count)));
}

export const useTrainingStore = create<TrainingStoreState>((set, get) => ({
  loading: false,
  rescanningHistory: false,
  allCases: [],
  prefs: [],
  srsCards: [],
  trainingDecks: [],
  smartSrsReport: null,
  analyzedSolvesCount: 0,

  activeHubTab: 'srs',
  hubTabManualOverride: false,
  filter: {
    source: 'subset',
    subsets: ['F2L', 'AF2L', 'OLL', 'PLL'],
    directions: [],
    limit: 30,
  },
  mode: 'auto',
  queueMode: 'random',
  drillCount: 3,
  strictAlgMode: true,

  sessionActive: false,
  returnRouteOnExit: null,
  activeCustomDeckId: null,
  activeCustomDeckName: null,
  deck: [],
  currentIndex: 0,
  loopRound: 1,
  drillRepIndex: 0,
  drillRepsByCase: {},
  lastDrillFeedback: null,
  sessionComplete: false,
  sessionStats: { ...EMPTY_SESSION_STATS },
  scrambleCounters: {},
  controller: null,
  drillTracker: null,
  drillProgress: null,
  repState: null,
  showHint: false,
  lastOutcome: null,
  completedRepsCount: 0,

  hydrate: async () => {
    const app = useAppStore.getState();
    if (!app.db.isOpen()) return;
    set({ loading: true });
    try {
      const [builtInCases, customRecords, prefs, trainingDecks] = await Promise.all([
        loadAllSubsets(),
        app.db.customCases.toArray(),
        app.db.algPreferences.toArray(),
        listTrainingDecks(app.db),
      ]);
      if (!app.db.isOpen()) {
        set({ loading: false });
        return;
      }

      const customCatalog: CatalogCase[] = customRecords.map((c) => ({
        id: c.id,
        subset: 'CUSTOM',
        group: c.group,
        name: c.name,
        mode: c.mode,
        baseAlg: c.baseAlg,
        variants: [{ moves: c.baseAlg, usagePct: null, usageSource: 'custom' }],
        scrambles: c.scrambles,
      }));

      const allCases = [...builtInCases, ...customCatalog];
      const lookup =
        app.lookupIndex ??
        buildCaseLookupIndex(
          builtInCases.filter(
            (c) =>
              c.subset === 'F2L' ||
              c.subset === 'AF2L' ||
              c.subset === 'OLL' ||
              c.subset === 'PLL',
          ),
        );
      const syncRes = await syncSolveHistoryToSrs(app.db, lookup, app.settings.targetTps);
      if (!app.db.isOpen()) {
        set({ loading: false });
        return;
      }
      const srsCards = await app.db.srsCards.toArray();
      const smartSrsReport = buildSmartSrsReport(srsCards, {
        targetTps: app.settings.targetTps,
        nowMs: Date.now(),
      });

      const hasHabits = srsCards.some((c) => c.habitFlagged);
      const hasSmartDue = smartSrsReport.recommendations.length > 0;
      const hasStarred = prefs.some((p) => p.starred);
      const hasCustomDecks = trainingDecks.length > 0;

      const autoHubTab: TrainingHubTab =
        hasHabits || hasSmartDue
          ? 'srs'
          : hasCustomDecks || hasStarred
            ? 'decks'
            : 'quick';

      set((s) => ({
        loading: false,
        allCases,
        prefs,
        srsCards,
        trainingDecks,
        smartSrsReport,
        analyzedSolvesCount: syncRes.totalAnalyzedSolves,
        strictAlgMode: app.settings.strictAlgDrill,
        activeHubTab: s.hubTabManualOverride ? s.activeHubTab : autoHubTab,
      }));
      await app.refreshSrsCounters();
    } catch (err) {
      set({ loading: false });
      if (err instanceof Error && err.name === 'DatabaseClosedError') return;
      throw err;
    }
  },

  setActiveHubTab: (tab) => set({ activeHubTab: tab, hubTabManualOverride: true }),

  rescanSolveHistory: async () => {
    set({ rescanningHistory: true });
    try {
      const app = useAppStore.getState();
      const s = get();
      const allCases = s.allCases.length > 0 ? s.allCases : await loadAllSubsets();
      const lookup =
        app.lookupIndex ??
        buildCaseLookupIndex(
          allCases.filter(
            (c) => c.subset === 'F2L' || c.subset === 'AF2L' || c.subset === 'OLL' || c.subset === 'PLL',
          ),
        );
      const res = await syncSolveHistoryToSrs(app.db, lookup, app.settings.targetTps, {
        forceRebuild: true,
      });
      const srsCards = await app.db.srsCards.toArray();
      const smartSrsReport = buildSmartSrsReport(srsCards, {
        targetTps: app.settings.targetTps,
        nowMs: Date.now(),
      });
      set({
        srsCards,
        smartSrsReport,
        analyzedSolvesCount: res.totalAnalyzedSolves,
      });
      await app.refreshSrsCounters();
      app.showToast(
        `Đã phân tích ${res.totalAnalyzedSolves} lượt giải → phát hiện ${smartSrsReport.recommendations.length} công thức cần ôn SRS`,
        'optimal',
      );
    } finally {
      set({ rescanningHistory: false });
    }
  },

  snoozeSrsCase: async (directionalId, days = 3) => {
    const app = useAppStore.getState();
    await snoozeSrsCardRecord(app.db, directionalId, days * 86_400_000);
    const srsCards = await app.db.srsCards.toArray();
    const smartSrsReport = buildSmartSrsReport(srsCards, {
      targetTps: app.settings.targetTps,
      nowMs: Date.now(),
    });
    set({ srsCards, smartSrsReport });
    await app.refreshSrsCounters();
    app.showToast(`Đã tạm ẩn case khỏi Cần ôn SRS trong ${days} ngày`, 'info');
  },

  practiceSmartSrsCase: (evaluation) => {
    const s = get();
    const items = buildTrainingDeckFromIds({
      cases: s.allCases,
      prefs: s.prefs,
      srsCards: s.srsCards,
      directionalIds: [evaluation.directionalId],
    });
    if (items.length === 0) return;
    get().startDirectDeck(items, evaluation.recommendedMode, {
      queueMode: 'drill',
      drillCount: s.drillCount,
      customDeckId: null,
      customDeckName: 'Cần ôn SRS',
    });
  },

  startSmartSrsSubset: (directionalIds, title = 'Cần ôn SRS thông minh') => {
    const s = get();
    const items = buildTrainingDeckFromIds({
      cases: s.allCases,
      prefs: s.prefs,
      srsCards: s.srsCards,
      directionalIds,
    });
    if (items.length === 0) {
      useAppStore.getState().showToast('Không có công thức nào trong danh sách cần ôn này.', 'warning');
      return;
    }
    get().startDirectDeck(items, s.mode, {
      queueMode: s.queueMode,
      drillCount: s.drillCount,
      customDeckId: null,
      customDeckName: title,
    });
  },

  setFilter: (patch) => set((s) => ({ filter: { ...s.filter, ...patch } })),
  setMode: (mode) => set({ mode }),
  setQueueMode: (queueMode) => set({ queueMode }),
  setLiveQueueMode: (queueMode) => {
    set({ queueMode, lastDrillFeedback: null });
    if (get().sessionActive) {
      get().startCurrentRep(false);
    }
  },
  setLiveTrainingMode: (mode) => {
    set({ mode });
    if (get().sessionActive) {
      get().startCurrentRep(false);
    }
  },
  setDrillCount: (count) => set({ drillCount: clampDrillCount(count) }),
  setStrictAlgMode: (strictAlgMode) => {
    set({ strictAlgMode });
    void useAppStore.getState().saveSettingsPatch({ strictAlgDrill: strictAlgMode });
  },

  saveCustomDeck: async (deck) => {
    const app = useAppStore.getState();
    const saved = await saveTrainingDeckRecord(app.db, deck);
    const trainingDecks = await listTrainingDecks(app.db);
    set({ trainingDecks });
    return saved;
  },

  deleteCustomDeck: async (deckId) => {
    const app = useAppStore.getState();
    await deleteTrainingDeckRecord(app.db, deckId);
    const trainingDecks = await listTrainingDecks(app.db);
    set({ trainingDecks });
  },

  startCustomDeck: async (deckId, overrideQueueMode, overrideDrillCount) => {
    const s = get();
    if (s.allCases.length === 0) {
      await get().hydrate();
    }
    const latest = get();
    const savedDeck = latest.trainingDecks.find((d) => d.id === deckId);
    if (!savedDeck) {
      useAppStore.getState().showToast('Không tìm thấy phiên tập đã lưu.', 'warning');
      return;
    }

    const items = buildTrainingDeckFromIds({
      cases: latest.allCases,
      prefs: latest.prefs,
      srsCards: latest.srsCards,
      directionalIds: savedDeck.directionalIds,
    });

    if (items.length === 0) {
      useAppStore
        .getState()
        .showToast('Phiên tập này chưa có công thức hợp lệ — hãy bấm Sửa để chọn công thức.', 'warning');
      return;
    }

    const effectiveQueueMode = overrideQueueMode ?? savedDeck.queueMode;
    const effectiveDrillCount = clampDrillCount(overrideDrillCount ?? savedDeck.drillCount);
    const effectiveTrainingMode = savedDeck.trainingMode ?? latest.mode;

    get().startDirectDeck(items, effectiveTrainingMode, {
      queueMode: effectiveQueueMode,
      drillCount: effectiveDrillCount,
      customDeckId: savedDeck.id,
      customDeckName: savedDeck.name,
    });
  },

  startSession: async (overrideFilter, overrideMode) => {
    const s = get();
    if (s.allCases.length === 0) {
      await get().hydrate();
    }
    const latest = get();
    const mergedFilter: DeckFilter = { ...latest.filter, ...overrideFilter };
    const effectiveMode = overrideMode ?? latest.mode;

    const app = useAppStore.getState();
    const deck = buildTrainingDeck({
      cases: latest.allCases,
      prefs: latest.prefs,
      srsCards: latest.srsCards,
      filter: mergedFilter,
      targetTps: app.settings.targetTps,
    });

    if (deck.length === 0) {
      useAppStore
        .getState()
        .showToast('Không có case nào khớp bộ lọc — hãy chọn bộ công thức hoặc gắn * trước.', 'warning');
      return;
    }

    set({ filter: mergedFilter });
    get().startDirectDeck(deck, effectiveMode, {
      queueMode: latest.queueMode,
      drillCount: latest.drillCount,
      customDeckId: null,
      customDeckName: null,
    });
  },

  startDirectDeck: (items, mode = 'auto', options) => {
    if (items.length === 0) return;
    const latest = get();
    const queueMode = options?.queueMode ?? latest.queueMode;
    const drillCount = clampDrillCount(options?.drillCount ?? latest.drillCount);
    const initialIndex =
      queueMode === 'random' && items.length > 1
        ? Math.floor(Math.random() * items.length)
        : 0;

    set({
      deck: items,
      mode,
      queueMode,
      drillCount,
      activeCustomDeckId: options?.customDeckId ?? null,
      activeCustomDeckName: options?.customDeckName ?? null,
      currentIndex: initialIndex,
      loopRound: 1,
      drillRepIndex: 0,
      drillRepsByCase: {},
      lastDrillFeedback: null,
      sessionComplete: false,
      sessionStats: { ...EMPTY_SESSION_STATS },
      scrambleCounters: {},
      sessionActive: true,
      returnRouteOnExit: options?.returnRouteOnExit ?? null,
      completedRepsCount: 0,
      lastOutcome: null,
    });
    get().startCurrentRep(false);
  },

  restartSession: () => {
    const s = get();
    if (s.deck.length === 0) return;
    get().startDirectDeck(s.deck, s.mode, {
      queueMode: s.queueMode,
      drillCount: s.drillCount,
      customDeckId: s.activeCustomDeckId,
      customDeckName: s.activeCustomDeckName,
      returnRouteOnExit: s.returnRouteOnExit,
    });
  },

  exitSession: () => {
    resetDrillClockAnchor();
    set({
      sessionActive: false,
      returnRouteOnExit: null,
      activeCustomDeckId: null,
      activeCustomDeckName: null,
      drillRepsByCase: {},
      lastDrillFeedback: null,
      sessionComplete: false,
      controller: null,
      drillTracker: null,
      drillProgress: null,
      repState: null,
      showHint: false,
      lastOutcome: null,
    });
    void get().hydrate();
  },

  startCurrentRep: (advanceScramble = false) => {
    const s = get();
    const item = s.deck[s.currentIndex];
    if (!item) return;

    const app = useAppStore.getState();
    const effectiveStage = resolveEffectiveStage(item, s.mode);
    const targetExecMs =
      item.medianExecMs ?? Math.round((item.selectedStm / app.settings.targetTps) * 1000);

    const poolSize = Math.max(1, item.directionalCase.scrambles.length);
    const nextIdx = pickScrambleIndex({
      queueMode: s.queueMode,
      poolSize,
      prevIndex: s.scrambleCounters[item.directionalId],
      advance: advanceScramble,
    });

    const ctrl = new TrainingRepController({
      directionalCase: item.directionalCase,
      targetAlgMoves: item.selectedMoves,
      targetExecMs,
      stage: effectiveStage,
      strictAlgMode: s.strictAlgMode,
      scrambleIndex: nextIdx,
      initialFacelets: relabelFaceletsZ2(app.facelets),
    });

    if (s.queueMode === 'drill') {
      // Pure muscle-memory Drill mode: works from ANY cube state with ZERO setup scramble
      // and ZERO recognition timing — tracks execution of the target alg continuously!
      ctrl.skipSetupToReady(Date.now());
      const drillTracker = new DrillSequenceTracker(item.selectedMoves, item.selectedStm);
      resetDrillClockAnchor();
      set({
        scrambleCounters: { ...s.scrambleCounters, [item.directionalId]: nextIdx },
        controller: ctrl,
        drillTracker,
        drillProgress: drillTracker.getProgress(),
        repState: ctrl.getState(),
        showHint: s.mode !== 'drill',
        lastOutcome: null,
        sessionComplete: false,
      });
      return;
    }

    set({
      scrambleCounters: { ...s.scrambleCounters, [item.directionalId]: nextIdx },
      controller: ctrl,
      drillTracker: null,
      drillProgress: null,
      repState: ctrl.getState(),
      showHint: effectiveStage === 'learn',
      lastOutcome: null,
      sessionComplete: false,
    });
  },

  cycleScramble: () => {
    get().startCurrentRep(true);
  },

  selectCaseIndex: (index) => {
    const s = get();
    if (s.deck.length === 0) return;
    const clamped = Math.max(0, Math.min(s.deck.length - 1, index));
    set({
      currentIndex: clamped,
      drillRepIndex: 0,
      lastDrillFeedback: null,
      sessionComplete: false,
    });
    get().startCurrentRep(false);
  },

  clearDrillReps: (directionalId) => {
    set((s) => {
      const targetId = directionalId ?? s.deck[s.currentIndex]?.directionalId;
      if (!targetId) return { drillRepsByCase: {}, lastDrillFeedback: null, drillRepIndex: 0 };
      const next = { ...s.drillRepsByCase };
      delete next[targetId];
      return {
        drillRepsByCase: next,
        lastDrillFeedback: null,
        drillRepIndex: 0,
      };
    });
  },

  nextCase: () => {
    const s = get();
    if (s.deck.length === 0) return;

    // In Drill mode, explicit user Next / [R4] switches to the next algorithm in the deck
    // (wrapping cleanly so user controls when to change algorithms; 1-case deck simply rotates scramble)
    if (s.queueMode === 'drill') {
      if (s.deck.length <= 1) {
        get().startCurrentRep(true);
        return;
      }
      const nextIdx = (s.currentIndex + 1) % s.deck.length;
      set({
        currentIndex: nextIdx,
        drillRepIndex: 0,
        lastDrillFeedback: null,
        sessionComplete: false,
      });
      get().startCurrentRep(false);
      return;
    }

    const currItem = s.deck[s.currentIndex];
    const transition = pickNextQueuePosition({
      queueMode: s.queueMode,
      deckLength: s.deck.length,
      currentIndex: s.currentIndex,
      drillRepIndex: s.drillRepIndex,
      drillCount: s.drillCount,
      loopRound: s.loopRound,
    });

    if (transition.sessionComplete) {
      set({
        sessionComplete: true,
        controller: null,
      });
      return;
    }

    const stayingOnSameCase = transition.nextIndex === s.currentIndex;
    const nextCounters = { ...s.scrambleCounters };
    if (!stayingOnSameCase && currItem) {
      const poolSize = Math.max(1, currItem.directionalCase.scrambles.length);
      nextCounters[currItem.directionalId] = pickScrambleIndex({
        queueMode: s.queueMode,
        poolSize,
        prevIndex: s.scrambleCounters[currItem.directionalId],
        advance: true,
      });
    }

    set({
      currentIndex: transition.nextIndex,
      drillRepIndex: transition.nextDrillRepIndex,
      loopRound: transition.nextLoopRound,
      scrambleCounters: nextCounters,
      lastDrillFeedback: null,
      sessionComplete: false,
    });
    get().startCurrentRep(stayingOnSameCase || s.queueMode === 'random');
  },

  skipToNextCase: () => {
    get().nextCase();
  },

  repeatCase: () => {
    const s = get();
    if (s.sessionComplete) {
      get().restartSession();
      return;
    }
    if (s.queueMode === 'drill' && s.drillTracker) {
      const progress = s.drillTracker.reset();
      resetDrillClockAnchor();
      set({ drillProgress: progress });
      return;
    }
    get().startCurrentRep(true);
  },

  retrySetup: () => {
    get().startCurrentRep(false);
  },

  skipSetup: () => {
    const ctrl = get().controller;
    if (!ctrl) return;
    ctrl.skipSetupToReady(Date.now());
    set({ repState: ctrl.getState() });
  },

  toggleHint: () => {
    const s = get();
    const nextShow = !s.showHint;
    if (nextShow && s.controller && s.repState?.stage !== 'learn') {
      s.controller.markHintUsed();
    }
    set({ showHint: nextShow, repState: s.controller?.getState() ?? s.repState });
  },

  toggleCurrentStar: async () => {
    const s = get();
    const item = s.deck[s.currentIndex];
    if (!item) return;
    const app = useAppStore.getState();
    const updated = await toggleStarDirection(app.db, item.caseId, item.direction);

    const nextDeck = s.deck.map((d, i) =>
      i === s.currentIndex ? { ...d, starred: updated.starred } : d,
    );
    set({ deck: nextDeck });
    app.showToast(
      updated.starred
        ? `Đã gắn sao (*) ${item.directionalCase.name} [${item.direction}]`
        : `Đã bỏ sao ${item.directionalCase.name} [${item.direction}]`,
      'info',
    );
  },

  switchMode: () => {
    const s = get();
    const nextMode: TrainingMode = s.mode === 'learn' ? 'drill' : 'learn';
    set({ mode: nextMode });
    get().startCurrentRep(false);
    useAppStore
      .getState()
      .showToast(
        nextMode === 'learn' ? 'Chuyển sang Learn (có gợi ý trigger)' : 'Chuyển sang Blind Drill (SRS)',
        'info',
      );
  },

  overrideRating: async (rating) => {
    const s = get();
    const item = s.deck[s.currentIndex];
    const outcome = s.lastOutcome;
    const res = s.repState?.result;
    if (!item || !outcome || !res) return;

    const app = useAppStore.getState();
    const applied = applyRepToSrsCard(outcome.cardSnapshotBeforeRep, {
      rating,
      recogMs: res.recognitionMs,
      execMs: res.executionMs,
    });

    await app.db.srsCards.put(applied.card);
    await app.refreshSrsCounters();

    const nextDeck = s.deck.map((d, i) =>
      i === s.currentIndex
        ? {
            ...d,
            stage: applied.card.stage,
            habitFlagged: applied.card.habitFlagged,
            srsCard: applied.card,
          }
        : d,
    );

    set({
      deck: nextDeck,
      lastOutcome: {
        ...outcome,
        rating,
        nextIntervalLabel: formatIntervalLabel(applied.nextIntervalMs),
        promotedTo: applied.promotedTo,
        clearedHabitFlag: applied.clearedHabitFlag,
      },
    });
    app.showToast(`Đã chỉnh chấm điểm: ${RATING_LABELS[rating]}`, 'info');
  },

  processPhysicalCubeMove: async (rawMoveStr, rawFacelets, timestampMs, cubeTimestampMs) => {
    const s = get();
    const preciseTs = resolveDrillMoveTimestampMs(timestampMs, cubeTimestampMs);
    if (s.sessionActive && !s.sessionComplete && s.queueMode === 'drill' && s.drillTracker) {
      await handleMuscleMemoryDrillMove(rawMoveStr, preciseTs, get, set);
      return;
    }
    const cfopMove = mapMoveZ2(rawMoveStr);
    const cfopFacelets = relabelFaceletsZ2(rawFacelets);
    await get().processCubeMove(cfopMove, cfopFacelets, preciseTs);
  },

  reconcileAuthoritativeFacelets: async (rawFacelets, timestampMs) => {
    const s = get();
    if (!s.sessionActive || s.sessionComplete || !s.controller || s.queueMode === 'drill') return;
    const item = s.deck[s.currentIndex];
    if (!item) return;

    const prevPhase = s.repState?.phase;
    const cfopFacelets = relabelFaceletsZ2(rawFacelets);
    const nextState = s.controller.syncFacelets(cfopFacelets, timestampMs);
    set({ repState: nextState });

    if (prevPhase !== 'result' && nextState.phase === 'result' && nextState.result) {
      await persistCompletedTrainingRep(item, nextState.result, timestampMs, get, set);
    }
  },

  processCubeMove: async (moveStr, facelets, timestampMs) => {
    const s = get();
    if (!s.sessionActive || s.sessionComplete) return;
    if (s.queueMode === 'drill' && s.drillTracker) {
      await handleMuscleMemoryDrillMove(moveStr, timestampMs, get, set);
      return;
    }
    if (!s.controller) return;
    const item = s.deck[s.currentIndex];
    if (!item) return;

    const prevPhase = s.repState?.phase;
    const nextState = s.controller.handleMove(moveStr, facelets, timestampMs);
    set({ repState: nextState });

    // Persist FSRS result when rep transitions into 'result'
    if (prevPhase !== 'result' && nextState.phase === 'result' && nextState.result) {
      await persistCompletedTrainingRep(item, nextState.result, timestampMs, get, set);
    }
  },
}));

async function handleMuscleMemoryDrillMove(
  moveStr: string,
  timestampMs: number,
  get: () => TrainingStoreState,
  set: (partial: Partial<TrainingStoreState>) => void,
): Promise<void> {
  const s = get();
  const tracker = s.drillTracker;
  const item = s.deck[s.currentIndex];
  if (!tracker || !item) return;

  const { completedRep, progress } = tracker.pushMove(moveStr, timestampMs);
  set({ drillProgress: progress });

  if (!completedRep) return;

  const app = useAppStore.getState();
  const targetExecMs =
    item.medianExecMs ?? Math.round((item.selectedStm / app.settings.targetTps) * 1000);
  const autoRating = computeAutoRating({
    solvedCorrectly: true,
    matchedSavedAlg: true,
    strictAlgMode: false,
    usedHint: false,
    wrongTurns: 0,
    recognitionMs: 0,
    executionMs: completedRep.executionMs,
    targetExecMs,
  });

  await persistCompletedTrainingRep(
    item,
    {
      recognitionMs: 0,
      executionMs: completedRep.executionMs,
      totalMs: completedRep.executionMs,
      actualMoves: [],
      actualStm: completedRep.stm,
      matchedSavedAlg: true,
      usedHint: false,
      wrongTurns: 0,
      autoRating,
    },
    completedRep.completedAtMs,
    get,
    set,
    { skipNextRepReset: true },
  );
}

async function persistCompletedTrainingRep(
  item: TrainingDeckItem,
  repResult: NonNullable<RepControllerState['result']>,
  timestampMs: number,
  get: () => TrainingStoreState,
  set: (partial: Partial<TrainingStoreState>) => void,
  options?: { skipNextRepReset?: boolean },
): Promise<void> {
  const s = get();
  const app = useAppStore.getState();
  const existingCard =
    (await app.db.srsCards.get(item.directionalId)) ??
    createInitialSrsCard(item.caseId, item.direction, timestampMs);

  const applied = applyRepToSrsCard(existingCard, {
    rating: repResult.autoRating,
    recogMs: repResult.recognitionMs,
    execMs: repResult.executionMs,
    nowMs: timestampMs,
  });

  await app.db.transaction('rw', app.db.srsCards, app.db.reviewLogs, async () => {
    await app.db.srsCards.put(applied.card);
    await app.db.reviewLogs.add({
      directionalId: item.directionalId,
      timestamp: timestampMs,
      rating: repResult.autoRating,
      recogMs: repResult.recognitionMs,
      execMs: repResult.executionMs,
      source: 'training',
    });
  });

  await app.refreshSrsCounters();

  const nextDeck = s.deck.map((d, i) =>
    i === s.currentIndex
      ? {
          ...d,
          stage: applied.card.stage,
          habitFlagged: applied.card.habitFlagged,
          medianExecMs: applied.card.medianExecMs,
          srsCard: applied.card,
        }
      : d,
  );

  const nextIntervalLabel = formatIntervalLabel(applied.nextIntervalMs);
  const latestBeforeUpdate = get();
  const prevCaseReps = latestBeforeUpdate.drillRepsByCase[item.directionalId] ?? [];
  const execSec = Math.max(0.04, repResult.executionMs / 1000);
  const tps = Number((Math.max(1, repResult.actualStm) / execSec).toFixed(2));
  const repEntry: DrillRepEntry = {
    id: `drep-${timestampMs}-${prevCaseReps.length + 1}`,
    repNumber: prevCaseReps.length + 1,
    directionalId: item.directionalId,
    totalMs: repResult.totalMs,
    recognitionMs: repResult.recognitionMs,
    executionMs: repResult.executionMs,
    actualStm: repResult.actualStm,
    tps,
    matchedSavedAlg: repResult.matchedSavedAlg,
    rating: repResult.autoRating,
    timestampMs,
  };
  const isDrill = latestBeforeUpdate.queueMode === 'drill';

  set({
    deck: nextDeck,
    completedRepsCount: latestBeforeUpdate.completedRepsCount + 1,
    drillRepIndex: isDrill ? prevCaseReps.length + 1 : latestBeforeUpdate.drillRepIndex,
    drillRepsByCase: isDrill
      ? {
          ...latestBeforeUpdate.drillRepsByCase,
          [item.directionalId]: [...prevCaseReps, repEntry],
        }
      : latestBeforeUpdate.drillRepsByCase,
    lastDrillFeedback: isDrill
      ? {
          repNumber: repEntry.repNumber,
          totalMs: repEntry.totalMs,
          recognitionMs: repEntry.recognitionMs,
          executionMs: repEntry.executionMs,
          actualStm: repEntry.actualStm,
          tps: repEntry.tps,
          matchedSavedAlg: repEntry.matchedSavedAlg,
          rating: repEntry.rating,
          nextIntervalLabel,
        }
      : null,
    sessionStats: {
      totalReps: latestBeforeUpdate.sessionStats.totalReps + 1,
      matchedCount:
        latestBeforeUpdate.sessionStats.matchedCount +
        (repResult.matchedSavedAlg ? 1 : 0),
      totalRecogMs: latestBeforeUpdate.sessionStats.totalRecogMs + repResult.recognitionMs,
      totalExecMs: latestBeforeUpdate.sessionStats.totalExecMs + repResult.executionMs,
    },
    lastOutcome: {
      rating: repResult.autoRating,
      nextIntervalLabel,
      promotedTo: applied.promotedTo,
      clearedHabitFlag: applied.clearedHabitFlag,
      cardSnapshotBeforeRep: existingCard,
    },
  });

  // Continuous Drill mode: muscle-memory tracker stays immediately live for Rep #N+1
  // without resetting or asking for a setup scramble!
  if (isDrill && !options?.skipNextRepReset) {
    get().startCurrentRep(true);
  }
}

// Auto-reset Training session on route switch, AND continuously reconcile Training setup
// against physical cube facelets (e.g. BLE FACELETS sync, reconnect, packet recovery, or solved reset).
let prevTrackedRoute = useAppStore.getState().route;
let prevTrackedFacelets = useAppStore.getState().facelets;
useAppStore.subscribe((state) => {
  const nextRoute = state.route;
  if (prevTrackedRoute === 'training' && nextRoute !== 'training') {
    const trainState = useTrainingStore.getState();
    if (trainState.sessionActive || trainState.controller || trainState.repState) {
      useTrainingStore.setState({
        sessionActive: false,
        returnRouteOnExit: null,
        activeCustomDeckId: null,
        activeCustomDeckName: null,
        drillRepsByCase: {},
        lastDrillFeedback: null,
        sessionComplete: false,
        controller: null,
        drillTracker: null,
        drillProgress: null,
        repState: null,
        showHint: false,
        lastOutcome: null,
      });
    }
  }
  prevTrackedRoute = nextRoute;

  const faceletsChanged = state.facelets !== prevTrackedFacelets;
  prevTrackedFacelets = state.facelets;

  const trainState = useTrainingStore.getState();
  if (trainState.sessionActive && trainState.controller && trainState.repState && trainState.queueMode !== 'drill') {
    const { phase, setup } = trainState.repState;
    if (faceletsChanged && state.lastCubeMove === null && phase === 'executing') {
      // Authoritative BLE FACELETS snapshot during execution (e.g. lost final M/S/E packet) -> complete if solved!
      void trainState.reconcileAuthoritativeFacelets(state.facelets, Date.now());
    } else if (isSolved(state.facelets)) {
      const dirtySetup =
        phase === 'setup' && (setup.recoveryMoves.length > 0 || setup.completedCount > 0);
      const staleReadyAfterSync = phase === 'ready' && state.lastCubeMove === null;

      if (dirtySetup || staleReadyAfterSync) {
        trainState.controller.resetSetupToInitial();
        useTrainingStore.setState({ repState: trainState.controller.getState() });
      }
    } else if (faceletsChanged && state.lastCubeMove === null && (phase === 'setup' || phase === 'ready')) {
      // Authoritative BLE FACELETS snapshot (reconnect / packet recovery) -> reconcile setup directly!
      const cfopFacelets = relabelFaceletsZ2(state.facelets);
      const nextRepState = trainState.controller.syncFacelets(cfopFacelets, Date.now());
      useTrainingStore.setState({ repState: nextRepState });
    }
  }
});

export function formatQueueModeLabel(queueMode: TrainingQueueMode): string {
  if (queueMode === 'random') return 'Ngẫu nhiên';
  if (queueMode === 'loop') return 'Lặp vòng';
  return 'Drill';
}

export function toggleSubsetInList(
  current: readonly CfopSubset[] | undefined,
  target: CfopSubset,
): CfopSubset[] {
  const list = [...(current ?? [])];
  const idx = list.indexOf(target);
  if (idx >= 0) {
    list.splice(idx, 1);
  } else {
    list.push(target);
  }
  return list;
}

export function toggleDirectionInList(
  current: readonly DirectionId[] | undefined,
  target: DirectionId,
): DirectionId[] {
  const list = [...(current ?? [])];
  const idx = list.indexOf(target);
  if (idx >= 0) {
    list.splice(idx, 1);
  } else {
    list.push(target);
  }
  return list;
}
