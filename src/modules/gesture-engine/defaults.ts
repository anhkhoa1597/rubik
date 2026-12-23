import {
  ALL_6_GESTURES,
  type EditableGestureContext,
  type GestureAction,
  type GestureConfig,
  type GestureId8,
  type PartialGestureConfig,
} from './types';

export const ACTION_LABELS: Record<GestureAction, string> = {
  NONE: 'Không gán',
  RESET_GYRO: 'Reset Gyro',
  RESET_CUBE: 'Reset Cube',
  NAV_BACK: 'Quay lại / Đóng (Cố định L8)',
  NAV_PLAYGROUND: 'Sang Playground',
  NAV_TRAINING: 'Sang Training',
  NAV_ALGORITHMS: 'Sang Công thức',
  PLAYGROUND_NEXT_SCRAMBLE: 'Scramble mới',
  PLAYGROUND_PREV_SCRAMBLE: 'Scramble trước',
  PLAYGROUND_DELETE_LAST_SOLVE: 'Xóa lượt vừa giải',
  PLAYGROUND_TOGGLE_PLUS2: 'Bật/tắt +2 lượt cuối',
  PLAYGROUND_TOGGLE_DNF: 'Bật/tắt DNF lượt cuối',
  PLAYGROUND_OPEN_ANALYSIS: 'Mở phân tích CFOP',
  PLAYGROUND_STAR_FLAGGED_CASE: 'Gắn sao (*) case lỗi quán tính',
  PLAYGROUND_TOGGLE_INSPECTION: 'Bật/tắt Inspection 15s',
  PLAYGROUND_START_HABIT_DRILL: 'Drill ngay lỗi quán tính',
  PLAYGROUND_ABORT_SOLVE: 'Ngắt lượt đang đếm (U8)',
  TRAINING_START_PAUSE: 'Bắt đầu / Tạm dừng tập',
  TRAINING_RETRY_SETUP: 'Setup lại thế này',
  TRAINING_NEXT_CASE: 'Case tiếp theo',
  TRAINING_REPEAT_CASE: 'Lặp lại case hiện tại',
  TRAINING_TOGGLE_HINT: 'Hiện / ẩn gợi ý alg',
  TRAINING_TOGGLE_STAR: 'Gắn / bỏ sao (*) case này',
  TRAINING_SWITCH_MODE: 'Đổi Learn ↔ Drill',
  TRAINING_SRS_EASY: 'Chấm SRS: Dễ (Easy)',
  TRAINING_SRS_AGAIN: 'Chấm SRS: Ôn lại (Again)',
  ALGS_CYCLE_DIR_NEXT: 'Đổi hướng tiếp (4 hướng)',
  ALGS_CYCLE_DIR_PREV: 'Đổi hướng trước (4 hướng)',
  ALGS_NEXT_CASE: 'Case tiếp theo',
  ALGS_PREV_CASE: 'Case trước đó',
  ALGS_TOGGLE_PLAY: 'Phát / Dừng mô phỏng 3D',
  ALGS_TOGGLE_STAR: 'Gắn / bỏ sao (*) hướng này',
};

export const SHORT_ACTION_LABELS: Record<GestureAction, string> = {
  NONE: '—',
  RESET_GYRO: 'Gyro',
  RESET_CUBE: 'Reset',
  NAV_BACK: 'Quay lại',
  NAV_PLAYGROUND: 'Playground',
  NAV_TRAINING: 'Training',
  NAV_ALGORITHMS: 'Công thức',
  PLAYGROUND_NEXT_SCRAMBLE: 'Scramble',
  PLAYGROUND_PREV_SCRAMBLE: 'Scramble trước',
  PLAYGROUND_DELETE_LAST_SOLVE: 'Xóa lượt',
  PLAYGROUND_TOGGLE_PLUS2: '+2',
  PLAYGROUND_TOGGLE_DNF: 'DNF',
  PLAYGROUND_OPEN_ANALYSIS: 'Phân tích',
  PLAYGROUND_STAR_FLAGGED_CASE: 'Gắn sao',
  PLAYGROUND_TOGGLE_INSPECTION: 'Inspection',
  PLAYGROUND_START_HABIT_DRILL: 'Drill lỗi',
  PLAYGROUND_ABORT_SOLVE: 'Ngắt lượt',
  TRAINING_START_PAUSE: 'Bắt đầu/Dừng',
  TRAINING_RETRY_SETUP: 'Setup lại',
  TRAINING_NEXT_CASE: 'Case tiếp',
  TRAINING_REPEAT_CASE: 'Lặp lại',
  TRAINING_TOGGLE_HINT: 'Gợi ý',
  TRAINING_TOGGLE_STAR: 'Gắn sao',
  TRAINING_SWITCH_MODE: 'Learn/Drill',
  TRAINING_SRS_EASY: 'SRS Dễ',
  TRAINING_SRS_AGAIN: 'SRS Ôn lại',
  ALGS_CYCLE_DIR_NEXT: 'Đổi hướng',
  ALGS_CYCLE_DIR_PREV: 'Hướng trước',
  ALGS_NEXT_CASE: 'Case tiếp',
  ALGS_PREV_CASE: 'Case trước',
  ALGS_TOGGLE_PLAY: 'Phát/Dừng',
  ALGS_TOGGLE_STAR: 'Gắn sao',
};

export const DEFAULT_GESTURE_CONFIG: GestureConfig = {
  enabled: true,
  windowMs: 3000,
  abortWindowMs: 3000,
  cooldownMs: 500,
  showHud: false,
  maps: {
    'playground-idle': {
      U8: 'NONE',
      D8: 'NONE',
      R8: 'PLAYGROUND_NEXT_SCRAMBLE',
      L8: 'NAV_BACK',
      F8: 'PLAYGROUND_OPEN_ANALYSIS',
      B8: 'PLAYGROUND_TOGGLE_INSPECTION',
    },
    'training-learn': {
      U8: 'NONE',
      D8: 'NONE',
      R8: 'TRAINING_NEXT_CASE',
      L8: 'NAV_BACK',
      F8: 'TRAINING_TOGGLE_HINT',
      B8: 'TRAINING_REPEAT_CASE',
    },
    'training-drill': {
      U8: 'NONE',
      D8: 'NONE',
      R8: 'TRAINING_NEXT_CASE',
      L8: 'NAV_BACK',
      F8: 'TRAINING_TOGGLE_HINT',
      B8: 'TRAINING_REPEAT_CASE',
    },
    algorithms: {
      U8: 'NONE',
      D8: 'NONE',
      R8: 'ALGS_NEXT_CASE',
      L8: 'NAV_BACK',
      F8: 'ALGS_TOGGLE_PLAY',
      B8: 'ALGS_CYCLE_DIR_NEXT',
    },
  },
};

const EDITABLE_CONTEXTS: readonly EditableGestureContext[] = [
  'playground-idle',
  'training-learn',
  'training-drill',
  'algorithms',
];

/**
 * Legacy 12-gesture defaults whose actions moved onto CW slots when CCW ('4) gestures were removed.
 * When migrating a saved pre-update map (identifiable by presence of legacy CCW keys like U'4/R'4),
 * untouched legacy defaults automatically upgrade to the current defaults while preserving custom remaps.
 */
const LEGACY_12_CW_DEFAULTS: Record<EditableGestureContext, Partial<Record<GestureId8, GestureAction>>> = {
  'playground-idle': {
    R8: 'PLAYGROUND_TOGGLE_PLUS2',
  },
  'training-learn': {
    L8: 'TRAINING_SWITCH_MODE',
    B8: 'TRAINING_SRS_EASY',
  },
  'training-drill': {
    L8: 'TRAINING_SWITCH_MODE',
    B8: 'TRAINING_SRS_EASY',
  },
  algorithms: {
    L8: 'NAV_TRAINING',
    B8: 'NONE',
  },
};

const LEGACY_CCW_KEYS = ["U'4", "D'4", "R'4", "L'4", "F'4", "B'4"] as const;

export function mergeGestureConfig(partial?: PartialGestureConfig): GestureConfig {
  if (!partial) {
    return structuredClone(DEFAULT_GESTURE_CONFIG);
  }

  // Detect legacy 4-turn persisted configs (keys like R4/L4 instead of R8/L8) so we can
  // automatically widen old 4-turn windowMs (e.g. 1800ms) to a comfortable 8-turn window (3000ms).
  const hasLegacy4xMaps = Boolean(
    partial.maps &&
      EDITABLE_CONTEXTS.some((ctx) => {
        const override = partial.maps?.[ctx] as Record<string, unknown> | undefined;
        return Boolean(override && !('R8' in override) && ('R4' in override || 'L4' in override || 'F4' in override || 'B4' in override));
      }),
  );

  const merged: GestureConfig = {
    enabled: partial.enabled ?? DEFAULT_GESTURE_CONFIG.enabled,
    windowMs:
      hasLegacy4xMaps && partial.windowMs !== undefined && partial.windowMs < 2500
        ? DEFAULT_GESTURE_CONFIG.windowMs
        : (partial.windowMs ?? DEFAULT_GESTURE_CONFIG.windowMs),
    abortWindowMs: partial.abortWindowMs ?? DEFAULT_GESTURE_CONFIG.abortWindowMs,
    cooldownMs: partial.cooldownMs ?? DEFAULT_GESTURE_CONFIG.cooldownMs,
    showHud: partial.showHud ?? DEFAULT_GESTURE_CONFIG.showHud,
    maps: structuredClone(DEFAULT_GESTURE_CONFIG.maps),
  };

  if (partial.maps) {
    for (const ctx of EDITABLE_CONTEXTS) {
      const override = partial.maps[ctx] as Record<string, GestureAction | undefined> | undefined;
      if (override) {
        const isLegacy12Map = LEGACY_CCW_KEYS.some((k) => k in override);
        for (const g of ALL_6_GESTURES) {
          const legacy4Key = `${g[0]}4`;
          const val = override[g] ?? override[legacy4Key];
          if (!val || !(val in ACTION_LABELS)) continue;
          // U8 (Reset Gyro) and D8 (Reset Cube) are fixed globally
          if (g === 'U8' || g === 'D8' || val === 'RESET_GYRO' || val === 'RESET_CUBE') {
            continue;
          }
          if (isLegacy12Map && LEGACY_12_CW_DEFAULTS[ctx][g] === val) {
            continue;
          }
          merged.maps[ctx][g] = val;
        }
      }
      // L8 is permanently fixed as Back / Close across every screen
      merged.maps[ctx].L8 = 'NAV_BACK';
    }
  }
  return merged;
}
