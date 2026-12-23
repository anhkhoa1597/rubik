import {
  ALL_6_GESTURES,
  type EditableGestureContext,
  type GestureAction,
  type GestureConfig,
  type GestureId4,
  type PartialGestureConfig,
} from './types';

export const ACTION_LABELS: Record<GestureAction, string> = {
  NONE: 'Không gán',
  RESET_GYRO: 'Reset Gyro',
  RESET_CUBE: 'Reset Cube',
  NAV_BACK: 'Quay lại / Đóng (Cố định L4)',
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
  windowMs: 1800,
  abortWindowMs: 3000,
  cooldownMs: 500,
  showHud: true,
  maps: {
    'playground-idle': {
      U4: 'NONE',
      D4: 'NONE',
      R4: 'PLAYGROUND_NEXT_SCRAMBLE',
      L4: 'NAV_BACK',
      F4: 'PLAYGROUND_OPEN_ANALYSIS',
      B4: 'PLAYGROUND_TOGGLE_INSPECTION',
    },
    'training-learn': {
      U4: 'NONE',
      D4: 'NONE',
      R4: 'TRAINING_NEXT_CASE',
      L4: 'NAV_BACK',
      F4: 'TRAINING_TOGGLE_HINT',
      B4: 'TRAINING_REPEAT_CASE',
    },
    'training-drill': {
      U4: 'NONE',
      D4: 'NONE',
      R4: 'TRAINING_NEXT_CASE',
      L4: 'NAV_BACK',
      F4: 'TRAINING_TOGGLE_HINT',
      B4: 'TRAINING_REPEAT_CASE',
    },
    algorithms: {
      U4: 'NONE',
      D4: 'NONE',
      R4: 'ALGS_NEXT_CASE',
      L4: 'NAV_BACK',
      F4: 'ALGS_TOGGLE_PLAY',
      B4: 'ALGS_CYCLE_DIR_NEXT',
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
 * untouched legacy defaults automatically upgrade to the new 6-CW defaults while preserving custom remaps.
 */
const LEGACY_12_CW_DEFAULTS: Record<EditableGestureContext, Partial<Record<GestureId4, GestureAction>>> = {
  'playground-idle': {
    R4: 'PLAYGROUND_TOGGLE_PLUS2',
  },
  'training-learn': {
    L4: 'TRAINING_SWITCH_MODE',
    B4: 'TRAINING_SRS_EASY',
  },
  'training-drill': {
    L4: 'TRAINING_SWITCH_MODE',
    B4: 'TRAINING_SRS_EASY',
  },
  algorithms: {
    L4: 'NAV_TRAINING',
    B4: 'NONE',
  },
};

const LEGACY_CCW_KEYS = ["U'4", "D'4", "R'4", "L'4", "F'4", "B'4"] as const;

export function mergeGestureConfig(partial?: PartialGestureConfig): GestureConfig {
  if (!partial) {
    return structuredClone(DEFAULT_GESTURE_CONFIG);
  }
  const merged: GestureConfig = {
    enabled: partial.enabled ?? DEFAULT_GESTURE_CONFIG.enabled,
    windowMs: partial.windowMs ?? DEFAULT_GESTURE_CONFIG.windowMs,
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
          const val = override[g];
          if (!val || !(val in ACTION_LABELS)) continue;
          // Reset Gyro (U8) and Reset Cube (D8) moved to 8x turns; clear legacy 4x bindings automatically
          if (val === 'RESET_GYRO' || val === 'RESET_CUBE') {
            continue;
          }
          if (isLegacy12Map && LEGACY_12_CW_DEFAULTS[ctx][g] === val) {
            continue;
          }
          merged.maps[ctx][g] = val;
        }
      }
      // L4 is permanently fixed as Back / Close across every screen
      merged.maps[ctx].L4 = 'NAV_BACK';
    }
  }
  return merged;
}
