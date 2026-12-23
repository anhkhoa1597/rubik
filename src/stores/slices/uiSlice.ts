import {
  getDocumentTitleForLocation,
  inferSubsetRouteFromCaseId,
  parseAppUrl,
  readInitialAppLocation,
  syncBrowserUrl,
  type DataSubRoute,
  type SettingsSectionId,
} from '../../modules/router/appRouter';
import {
  DEFAULT_APP_SETTINGS,
  updateSettings,
  type SessionRecord,
} from '../../modules/storage-backup';
import {
  buildLocationFromState,
  nextAlgDeepLinkNonce,
  type AlgorithmDeepLink,
  type AppSliceCreator,
  type UiSlice,
} from './shared';

let toastCounter = 0;

const INITIAL_APP_LOCATION = readInitialAppLocation();
const INITIAL_DATA_SUB_ROUTE: DataSubRoute =
  INITIAL_APP_LOCATION.route === 'algorithms'
    ? INITIAL_APP_LOCATION.dataView
    : { kind: 'hub' };
const INITIAL_SETTINGS_SECTION: SettingsSectionId =
  INITIAL_APP_LOCATION.route === 'settings' ? INITIAL_APP_LOCATION.section : 'hub';
const INITIAL_PENDING_ALG_TARGET: AlgorithmDeepLink | null =
  INITIAL_APP_LOCATION.route === 'algorithms' &&
  INITIAL_APP_LOCATION.dataView.kind === 'algorithms' &&
  INITIAL_APP_LOCATION.dataView.caseId
    ? {
        caseId: INITIAL_APP_LOCATION.dataView.caseId,
        direction: INITIAL_APP_LOCATION.dataView.direction,
        nonce: nextAlgDeepLinkNonce(),
      }
    : null;

export const createUiSlice: AppSliceCreator<UiSlice> = (set, get) => ({
  route: INITIAL_APP_LOCATION.route,
  routeHistory: [],
  dataSubRoute: INITIAL_DATA_SUB_ROUTE,
  settingsSection: INITIAL_SETTINGS_SECTION,
  settings: structuredClone(DEFAULT_APP_SETTINGS),
  macPrompt: null,
  syncModalOpen: false,
  testerModalOpen: false,
  sessionsSheetOpen: false,
  pendingAlgorithmTarget: INITIAL_PENDING_ALG_TARGET,
  toast: null,
  backHandlers: [],

  setRoute: (route, options) => {
    const prevRoute = get().route;
    get().gestureDetector.reset();
    if (prevRoute !== route && (prevRoute === 'playground' || route === 'playground')) {
      get().resetPlaygroundState();
    }
    const nextHistory =
      !options?.isBack && prevRoute !== route
        ? [...get().routeHistory.slice(-11), prevRoute]
        : get().routeHistory;
    set({ route, routeHistory: nextHistory });
    const after = get();
    if (!options?.fromPopState) {
      syncBrowserUrl(buildLocationFromState(after), options?.replaceUrl ? 'replace' : 'push');
    } else if (typeof document !== 'undefined') {
      document.title = getDocumentTitleForLocation(buildLocationFromState(after));
    }
    if (after.client && prevRoute !== route) {
      if (after.isMockCube) {
        if (route === 'training') {
          after.client.resetGyro('D');
        } else if (route === 'playground') {
          after.client.resetGyro('U');
        }
      } else if (route === 'playground' || route === 'training') {
        void after.client.requestFacelets();
      }
    }
  },

  setDataSubRoute: (dataSubRoute, options) => {
    const prevRoute = get().route;
    set({ dataSubRoute });
    if (prevRoute !== 'algorithms') {
      get().setRoute('algorithms', {
        fromPopState: options?.fromPopState,
        replaceUrl: options?.replaceUrl,
      });
      return;
    }
    if (!options?.fromPopState) {
      syncBrowserUrl(
        { route: 'algorithms', dataView: dataSubRoute },
        options?.replaceUrl ? 'replace' : 'push',
      );
    } else if (typeof document !== 'undefined') {
      document.title = getDocumentTitleForLocation({
        route: 'algorithms',
        dataView: dataSubRoute,
      });
    }
  },

  setSettingsSection: (settingsSection, options) => {
    const prevRoute = get().route;
    set({ settingsSection });
    if (prevRoute !== 'settings') {
      get().setRoute('settings', {
        fromPopState: options?.fromPopState,
        replaceUrl: options?.replaceUrl,
      });
      return;
    }
    if (!options?.fromPopState) {
      syncBrowserUrl(
        { route: 'settings', section: settingsSection },
        options?.replaceUrl ? 'replace' : 'push',
      );
    } else if (typeof document !== 'undefined') {
      document.title = getDocumentTitleForLocation({
        route: 'settings',
        section: settingsSection,
      });
    }
  },

  syncFromBrowserLocation: () => {
    if (typeof window === 'undefined') return;
    const loc = parseAppUrl(window.location.pathname, window.location.search);
    const curr = get();

    const modalPatch = {
      syncModalOpen: false,
      sessionsSheetOpen: false,
      selectedSolveId: null as string | null,
      selectedSolveDetail: null,
    };

    if (loc.route === 'algorithms') {
      const nextTarget: AlgorithmDeepLink | null =
        loc.dataView.kind === 'algorithms' && loc.dataView.caseId
          ? {
              caseId: loc.dataView.caseId,
              direction: loc.dataView.direction,
              nonce: nextAlgDeepLinkNonce(),
            }
          : null;
      set({
        ...modalPatch,
        dataSubRoute: loc.dataView,
        pendingAlgorithmTarget: nextTarget,
      });
    } else if (loc.route === 'settings') {
      set({
        ...modalPatch,
        settingsSection: loc.section,
        pendingAlgorithmTarget: null,
      });
    } else {
      set({
        ...modalPatch,
        pendingAlgorithmTarget: null,
      });
    }

    if (curr.route !== loc.route) {
      get().setRoute(loc.route, { isBack: true, fromPopState: true });
    } else if (typeof document !== 'undefined') {
      document.title = getDocumentTitleForLocation(loc);
    }
  },

  navigateBack: () => {
    const curr = get();

    if (curr.syncModalOpen) {
      set({ syncModalOpen: false });
      return;
    }
    if (curr.selectedSolveId !== null) {
      void curr.openSolveDetail(null);
      return;
    }
    if (curr.sessionsSheetOpen) {
      set({ sessionsSheetOpen: false });
      return;
    }
    if (curr.route === 'playground' && curr.postSolveSuggestions.length > 0) {
      curr.dismissTopSuggestion();
      return;
    }

    const handlers = [...curr.backHandlers];
    for (let i = handlers.length - 1; i >= 0; i--) {
      if (handlers[i]!()) {
        return;
      }
    }

    if (curr.route === 'playground') {
      if (curr.scrambleHistoryIdx > 0) {
        curr.prevScramble();
        return;
      }
      if (curr.routeHistory.length > 0) {
        const nextHistory = [...curr.routeHistory];
        const prevRoute = nextHistory.pop()!;
        set({ routeHistory: nextHistory });
        curr.setRoute(prevRoute, { isBack: true });
      }
      return;
    }

    const nextHistory = [...curr.routeHistory];
    const prevRoute = nextHistory.pop() ?? 'playground';
    set({ routeHistory: nextHistory });
    curr.setRoute(prevRoute, { isBack: true });
  },

  registerBackHandler: (fn) => {
    set((s) => ({ backHandlers: [...s.backHandlers, fn] }));
    return () => {
      set((s) => ({ backHandlers: s.backHandlers.filter((h) => h !== fn) }));
    };
  },

  showToast: (message, tone = 'info') => {
    const id = ++toastCounter;
    set({ toast: { id, message, tone } });
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        if (get().toast?.id === id) {
          set({ toast: null });
        }
      }, 2800);
    }
  },

  submitMacPrompt: (mac) => {
    const prompt = get().macPrompt;
    if (prompt) {
      set({ macPrompt: null });
      prompt.resolve(mac);
    }
  },

  setSyncModalOpen: (syncModalOpen) => set({ syncModalOpen }),
  setTesterModalOpen: (testerModalOpen) => set({ testerModalOpen }),
  setSessionsSheetOpen: (sessionsSheetOpen) => set({ sessionsSheetOpen }),

  openAlgorithmCase: (caseId, direction) => {
    if (!caseId) return;
    const coreMatch = get().coreCases.find((c) => c.id === caseId);
    const subset = coreMatch
      ? coreMatch.subset === 'F2L' || coreMatch.subset === 'AF2L'
        ? 'F2L_GROUP'
        : coreMatch.subset
      : inferSubsetRouteFromCaseId(caseId);
    const nextDataView: DataSubRoute = {
      kind: 'algorithms',
      subset,
      caseId,
      ...(direction ? { direction } : {}),
    };
    set({
      dataSubRoute: nextDataView,
      pendingAlgorithmTarget: {
        caseId,
        direction,
        nonce: nextAlgDeepLinkNonce(),
      },
      selectedSolveId: null,
      selectedSolveDetail: null,
    });
    if (get().route === 'algorithms') {
      syncBrowserUrl({ route: 'algorithms', dataView: nextDataView }, 'push');
    } else {
      get().setRoute('algorithms');
    }
  },

  clearPendingAlgorithmTarget: () => set({ pendingAlgorithmTarget: null }),

  saveSettingsPatch: async (patch) => {
    const state = get();
    const next = await updateSettings(state.db, patch);
    state.gestureDetector.updateConfig(next.gestureConfig);
    if (patch.inspectionEnabled !== undefined) {
      const activeSess = state.sessions.find((s) => s.id === state.activeSessionId);
      if (activeSess && activeSess.inspectionEnabled !== patch.inspectionEnabled) {
        const updatedSess: SessionRecord = {
          ...activeSess,
          inspectionEnabled: patch.inspectionEnabled,
        };
        await state.db.sessions.put(updatedSess);
        set({
          settings: next,
          sessions: state.sessions.map((s) => (s.id === updatedSess.id ? updatedSess : s)),
        });
        return;
      }
    }
    set({ settings: next });
  },
});
