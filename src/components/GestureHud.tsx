import { useState } from 'react';
import { ChevronDown, ChevronUp, Gamepad2 } from 'lucide-react';
import {
  ACTION_LABELS,
  ALL_6_GESTURES,
  SHORT_ACTION_LABELS,
  type EditableGestureContext,
  type GestureId4,
} from '../modules/gesture-engine';
import { useAppStore } from '../stores/useAppStore';

interface GestureHudProps {
  context: EditableGestureContext;
  isSolving?: boolean;
}

export function GestureHud({ context, isSolving = false }: GestureHudProps) {
  const gestureConfig = useAppStore((s) => s.settings.gestureConfig);
  const connectionStatus = useAppStore((s) => s.connectionStatus);
  const [expanded, setExpanded] = useState(false);

  if (!gestureConfig.enabled || !gestureConfig.showHud) return null;
  if (isSolving) {
    return (
      <div className="inline-flex items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)]/80 px-3 py-1 text-xs text-[var(--color-muted-foreground)]">
        <span className="font-mono-tabular font-semibold text-[var(--color-destructive)]">U8</span>
        <span>xoay U 8 lần để ngắt lượt</span>
      </div>
    );
  }

  if (connectionStatus !== 'connected') return null;

  const activeMap = gestureConfig.maps[context];
  const mapped4 = ALL_6_GESTURES.filter((g) => activeMap[g] !== 'NONE');

  // Show the top shortcuts in the collapsed bar, including fixed U8 Reset Gyro & L4 Back
  const preferredOrder: readonly GestureId4[] =
    context === 'playground-idle'
      ? ['R4', 'F4', 'L4', 'B4', 'U4', 'D4']
      : ['R4', 'L4', 'F4', 'B4', 'U4', 'D4'];
  const previewItems: { badge: string; label: string }[] = [
    { badge: 'U8', label: 'Gyro' },
    ...preferredOrder
      .filter((g) => activeMap[g] !== 'NONE')
      .slice(0, 2)
      .map((g) => ({ badge: g, label: SHORT_ACTION_LABELS[activeMap[g]] })),
  ];

  const expandedItems: { badge: string; label: string }[] = [
    ...mapped4.map((g) => ({ badge: g, label: ACTION_LABELS[activeMap[g]] })),
    { badge: 'U8', label: 'Reset Gyro (8× U / U\')' },
    { badge: 'D8', label: 'Reset Cube (8× D / D\')' },
  ];

  return (
    <div className="w-full max-w-2xl rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]/85 px-3.5 py-0.5 text-xs sm:text-[13.5px]">
      <button
        type="button"
        onClick={() => setExpanded((e) => !e)}
        className="w-full min-h-11 flex items-center justify-between gap-2 text-left cursor-pointer"
        aria-expanded={expanded}
      >
        <span className="inline-flex items-center gap-1.5 text-[var(--color-muted-foreground)]">
          <Gamepad2 className="h-3.5 w-3.5 text-[var(--color-accent)]" />
          <span>Điều khiển GAN i4 (4× / 8× thuận-ngược)</span>
        </span>
        <span className="inline-flex items-center gap-1 text-[var(--color-muted-foreground)]">
          {previewItems.length > 0 && (
            <span className="hidden sm:inline font-mono-tabular">
              {previewItems.map((item) => `${item.badge}: ${item.label}`).join(' · ')}
            </span>
          )}
          {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </span>
      </button>

      {expanded && (
        <div className="mt-2 pt-2 border-t border-[var(--color-border)] grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          {expandedItems.map((item) => (
            <div
              key={item.badge}
              className="flex items-center gap-1.5 rounded-md bg-[var(--color-background)]/70 px-2 py-1"
            >
              <span className="font-mono-tabular font-semibold text-[var(--color-accent)] min-w-7">
                {item.badge}
              </span>
              <span className="truncate text-[var(--color-muted-foreground)]">
                {item.label}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
