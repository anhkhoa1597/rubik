import { create } from 'zustand';
import { createBleSlice } from './slices/bleSlice';
import { createPlaygroundSlice } from './slices/playgroundSlice';
import { createSessionSlice } from './slices/sessionSlice';
import { createUiSlice } from './slices/uiSlice';
import type { AppState } from './slices/shared';

export type {
  AlgorithmDeepLink,
  AppLocation,
  AppRoute,
  AppState,
  BackHandler,
  CreateSessionOptions,
  DataSubRoute,
  ExternalGestureListener,
  ExternalMoveListener,
  MacPromptState,
  SettingsSectionId,
  TimerPhase,
  TimerTriggerSource,
  ToastNotice,
} from './slices/shared';

/**
 * Composed root Zustand store assembled from 4 focused domain slices:
 * - `uiSlice`: SPA URL routing, back navigation, settings, modals, toasts
 * - `bleSlice`: GAN i4 Web Bluetooth lifecycle, IMU recording, gesture routing, reconnect
 * - `playgroundSlice`: scrambles, dual-mode timer, inspection, CFOP post-solve analysis
 * - `sessionSlice`: Dexie hydration, sessions, incognito mode, solves CRUD, SRS counters
 */
export const useAppStore = create<AppState>()((...a) => ({
  ...createUiSlice(...a),
  ...createBleSlice(...a),
  ...createPlaygroundSlice(...a),
  ...createSessionSlice(...a),
}));
