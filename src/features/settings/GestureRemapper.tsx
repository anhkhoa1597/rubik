import { useState } from 'react';
import { Lock, RotateCcw } from 'lucide-react';
import {
  ACTION_LABELS,
  ALL_6_GESTURES,
  DEFAULT_GESTURE_CONFIG,
  type EditableGestureContext,
  type GestureAction,
  type GestureId4,
} from '../../modules/gesture-engine';
import { type U8AbortMode } from '../../modules/storage-backup';
import { useAppStore } from '../../stores/useAppStore';

const CONTEXT_TABS: readonly { id: EditableGestureContext; label: string }[] = [
  { id: 'playground-idle', label: 'Playground' },
  { id: 'training-learn', label: 'Training (Learn)' },
  { id: 'training-drill', label: 'Training (Drill)' },
  { id: 'algorithms', label: 'Công thức' },
];

const CONTEXT_ACTIONS: Record<EditableGestureContext, readonly GestureAction[]> = {
  'playground-idle': [
    'NONE',
    'PLAYGROUND_NEXT_SCRAMBLE',
    'PLAYGROUND_PREV_SCRAMBLE',
    'PLAYGROUND_DELETE_LAST_SOLVE',
    'PLAYGROUND_TOGGLE_PLUS2',
    'PLAYGROUND_TOGGLE_DNF',
    'PLAYGROUND_OPEN_ANALYSIS',
    'PLAYGROUND_STAR_FLAGGED_CASE',
    'PLAYGROUND_TOGGLE_INSPECTION',
    'PLAYGROUND_START_HABIT_DRILL',
    'NAV_TRAINING',
    'NAV_ALGORITHMS',
  ],
  'training-learn': [
    'NONE',
    'TRAINING_START_PAUSE',
    'TRAINING_RETRY_SETUP',
    'TRAINING_NEXT_CASE',
    'TRAINING_REPEAT_CASE',
    'TRAINING_TOGGLE_HINT',
    'TRAINING_TOGGLE_STAR',
    'TRAINING_SWITCH_MODE',
    'TRAINING_SRS_EASY',
    'TRAINING_SRS_AGAIN',
    'NAV_PLAYGROUND',
    'NAV_ALGORITHMS',
  ],
  'training-drill': [
    'NONE',
    'TRAINING_START_PAUSE',
    'TRAINING_RETRY_SETUP',
    'TRAINING_NEXT_CASE',
    'TRAINING_REPEAT_CASE',
    'TRAINING_TOGGLE_HINT',
    'TRAINING_TOGGLE_STAR',
    'TRAINING_SWITCH_MODE',
    'TRAINING_SRS_EASY',
    'TRAINING_SRS_AGAIN',
    'NAV_PLAYGROUND',
    'NAV_ALGORITHMS',
  ],
  algorithms: [
    'NONE',
    'ALGS_CYCLE_DIR_NEXT',
    'ALGS_CYCLE_DIR_PREV',
    'ALGS_NEXT_CASE',
    'ALGS_PREV_CASE',
    'ALGS_TOGGLE_PLAY',
    'ALGS_TOGGLE_STAR',
    'NAV_PLAYGROUND',
    'NAV_TRAINING',
  ],
};

export function GestureRemapper() {
  const settings = useAppStore((s) => s.settings);
  const saveSettingsPatch = useAppStore((s) => s.saveSettingsPatch);
  const showToast = useAppStore((s) => s.showToast);
  const [ctx, setCtx] = useState<EditableGestureContext>('playground-idle');

  const gc = settings.gestureConfig;

  const updateGestureConfig = async (
    patch: Partial<typeof gc>,
  ) => {
    await saveSettingsPatch({
      gestureConfig: {
        ...gc,
        ...patch,
      },
    });
  };

  const handleRemap = async (gesture: GestureId4, action: GestureAction) => {
    await saveSettingsPatch({
      gestureConfig: {
        ...gc,
        maps: {
          ...gc.maps,
          [ctx]: {
            ...gc.maps[ctx],
            [gesture]: action,
          },
        },
      },
    });
  };

  const handleResetDefaults = async () => {
    await saveSettingsPatch({
      gestureConfig: structuredClone(DEFAULT_GESTURE_CONFIG),
    });
    showToast('Đã khôi phục mặc định cho 6 cử chỉ GAN i4', 'info');
  };

  return (
    <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Điều khiển rảnh tay (4× &amp; 8× thuận/ngược)</h2>
          <p className="text-xs text-[var(--color-muted-foreground)]">
            Xoay cùng 1 mặt liên tiếp (thuận hoặc ngược chiều đều tính). Cố định: <code className="font-mono-tabular text-[var(--color-accent)]">L4</code> Quay lại / Đóng · <code className="font-mono-tabular text-[var(--color-accent)]">U8</code> Reset Gyro (khi rảnh) hoặc Ngắt lượt (khi đang giải) · <code className="font-mono-tabular text-[var(--color-accent)]">D8</code> Reset Cube về đã giải.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleResetDefaults()}
          className="min-h-11 px-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] text-xs inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Mặc định</span>
        </button>
      </div>

      {/* Global Gesture Toggles + U8 Behavior */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] p-3 flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-medium">Bật điều khiển bằng cube</p>
            <p className="text-[11px] text-[var(--color-muted-foreground)]">
              Nhận diện 6 mặt xoay 4× (thuận/ngược) &amp; U8
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-label="Bật hoặc tắt điều khiển bằng cube"
            aria-checked={gc.enabled}
            onClick={() => void updateGestureConfig({ enabled: !gc.enabled })}
            className="min-h-11 min-w-12 inline-flex items-center justify-center shrink-0 cursor-pointer rounded-lg"
          >
            <span
              className={`relative h-7 w-12 rounded-full transition-colors flex items-center ${
                gc.enabled ? 'bg-[var(--color-accent)]' : 'bg-[var(--color-muted)]'
              }`}
            >
              <span
                className={`block h-5 w-5 rounded-full bg-white transition-transform ${
                  gc.enabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </span>
          </button>
        </div>

        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] p-3 flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-medium">Hiện thanh gợi ý cử chỉ (HUD)</p>
            <p className="text-[11px] text-[var(--color-muted-foreground)]">
              Liếc nhanh chức năng từng mặt
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-label="Hiện hoặc ẩn thanh gợi ý cử chỉ"
            aria-checked={gc.showHud}
            onClick={() => void updateGestureConfig({ showHud: !gc.showHud })}
            className="min-h-11 min-w-12 inline-flex items-center justify-center shrink-0 cursor-pointer rounded-lg"
          >
            <span
              className={`relative h-7 w-12 rounded-full transition-colors flex items-center ${
                gc.showHud ? 'bg-[var(--color-accent)]' : 'bg-[var(--color-muted)]'
              }`}
            >
              <span
                className={`block h-5 w-5 rounded-full bg-white transition-transform ${
                  gc.showHud ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </span>
          </button>
        </div>

        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] p-3 space-y-1.5">
          <div className="flex justify-between text-xs">
            <label htmlFor="gesture-window-slider" className="font-medium">
              Cửa sổ xoay 4 lần
            </label>
            <span className="font-mono-tabular text-[var(--color-accent)]">{gc.windowMs} ms</span>
          </div>
          <input
            id="gesture-window-slider"
            type="range"
            min={1000}
            max={3000}
            step={100}
            value={gc.windowMs}
            onChange={(e) => void updateGestureConfig({ windowMs: Number(e.target.value) })}
            className="w-full accent-[var(--color-accent)]"
          />
        </div>

        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] p-3 space-y-1.5">
          <label htmlFor="u8-abort-select" className="block text-xs font-medium">
            Hành vi khi xoay <code className="font-mono-tabular text-[var(--color-destructive)]">U8</code> ngắt đồng hồ
          </label>
          <select
            id="u8-abort-select"
            value={settings.u8AbortMode}
            onChange={(e) =>
              void saveSettingsPatch({ u8AbortMode: e.target.value as U8AbortMode })
            }
            className="w-full min-h-11 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 text-xs"
          >
            <option value="cancel">Hủy lượt luôn (không lưu lịch sử)</option>
            <option value="dnf">Ngắt và lưu thành DNF</option>
          </select>
        </div>
      </div>

      {/* Context Tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {CONTEXT_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setCtx(t.id)}
            className={`min-h-11 px-3 rounded-lg text-xs font-medium shrink-0 border cursor-pointer transition-colors ${
              ctx === t.id
                ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-accent)]'
                : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Fixed 8x Reset Gestures Banner (U8 Reset Gyro / Abort, D8 Reset Cube) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2">
          <span className="font-mono-tabular text-xs font-bold text-[var(--color-accent)] min-w-9">
            U8
          </span>
          <div className="flex-1 min-h-10 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)]/60 px-2.5 inline-flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-medium text-[var(--color-foreground-secondary)]">
              Reset Gyro (rảnh) · Ngắt lượt (đang giải)
            </span>
            <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--color-accent)]" />
          </div>
        </div>
        <div className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2">
          <span className="font-mono-tabular text-xs font-bold text-[var(--color-accent)] min-w-9">
            D8
          </span>
          <div className="flex-1 min-h-10 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)]/60 px-2.5 inline-flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-medium text-[var(--color-foreground-secondary)]">
              Reset Cube về đã giải (Cố định 8×)
            </span>
            <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--color-accent)]" />
          </div>
        </div>
      </div>

      {/* 6 Face Gesture Mapping Rows (L4 locked as universal Back / Close) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {ALL_6_GESTURES.map((g) => (
          <div
            key={g}
            className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
          >
            <span className="font-mono-tabular text-xs font-bold text-[var(--color-accent)] min-w-9">
              {g}
            </span>
            {g === 'L4' ? (
              <div
                aria-label={`L4 cố định ở ${ctx}: Quay lại / Đóng`}
                className="flex-1 min-h-11 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)]/60 px-2.5 inline-flex items-center justify-between gap-2 text-xs text-[var(--color-muted-foreground)]"
              >
                <span className="truncate font-medium text-[var(--color-foreground-secondary)]">
                  Quay lại / Đóng (Cố định)
                </span>
                <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--color-accent)]" />
              </div>
            ) : (
              <select
                aria-label={`Gán chức năng cho ${g} ở ${ctx}`}
                value={gc.maps[ctx][g]}
                onChange={(e) => void handleRemap(g, e.target.value as GestureAction)}
                className="flex-1 min-h-11 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-xs focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]"
              >
                {CONTEXT_ACTIONS[ctx].map((action) => (
                  <option key={action} value={action}>
                    {ACTION_LABELS[action]}
                  </option>
                ))}
              </select>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
