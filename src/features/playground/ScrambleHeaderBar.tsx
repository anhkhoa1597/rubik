import type { RefObject } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  CFOP_SCRAMBLE_GROUPS,
  CFOP_SCRAMBLE_PRESETS,
  type CfopScramblePreset,
} from '../../modules/cube-engine';
import type { SessionRecord } from '../../modules/storage-backup';

export interface ScrambleHeaderBarProps {
  isScrambleReadyNoInspect: boolean;
  solveNumber: number;
  scrambleHistoryIdx: number;
  scrambleFrontierIdx: number;
  scramblePresetRef: RefObject<HTMLDivElement | null>;
  scramblePresetOpen: boolean;
  setScramblePresetOpen: (updater: boolean | ((prev: boolean) => boolean)) => void;
  switchingPreset: boolean;
  scramblePresetPillLabel: string;
  activeSession: SessionRecord | undefined;
  activeScramblePreset: CfopScramblePreset;
  onPrevScramble: () => void;
  onNextScramble: () => void;
  onSelectPreset: (preset: CfopScramblePreset) => void;
}

export function ScrambleHeaderBar({
  isScrambleReadyNoInspect,
  solveNumber,
  scrambleHistoryIdx,
  scrambleFrontierIdx,
  scramblePresetRef,
  scramblePresetOpen,
  setScramblePresetOpen,
  switchingPreset,
  scramblePresetPillLabel,
  activeSession,
  activeScramblePreset,
  onPrevScramble,
  onNextScramble,
  onSelectPreset,
}: ScrambleHeaderBarProps) {
  if (isScrambleReadyNoInspect) {
    return (
      <div className="min-h-11 flex items-center justify-center">
        <span className="font-mono-tabular text-sm text-[var(--color-disabled)]">
          #{solveNumber}
        </span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 text-xs text-[var(--color-muted-foreground)]">
      <button
        type="button"
        onClick={onPrevScramble}
        disabled={scrambleHistoryIdx <= 0}
        aria-label="Scramble trước"
        className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg hover:bg-[var(--color-surface)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer disabled:opacity-30"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>

      <span
        data-testid="scramble-index-label"
        title={
          scrambleHistoryIdx < scrambleFrontierIdx
            ? `Đang xem lại scramble #${scrambleHistoryIdx + 1} · Sau khi giải xong sẽ chuyển sang scramble #${scrambleFrontierIdx + 2}`
            : `Scramble #${scrambleHistoryIdx + 1}`
        }
        className="font-mono-tabular text-sm text-[var(--color-disabled)] inline-flex items-center gap-1.5"
      >
        <span>#{solveNumber}</span>
        {scrambleHistoryIdx < scrambleFrontierIdx && (
          <span
            data-testid="scramble-revisiting-badge"
            className="rounded-full bg-[var(--color-accent)]/15 border border-[var(--color-accent)]/35 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--color-accent)] leading-none"
          >
            ↺ #{scrambleHistoryIdx + 1}
          </span>
        )}
      </span>

      {/* Interactive CFOP Scramble Preset Selector (WCA default, csTimer-style CFOP list) */}
      <div ref={scramblePresetRef} className="relative">
        <button
          type="button"
          data-testid="scramble-preset-btn"
          aria-haspopup="listbox"
          aria-expanded={scramblePresetOpen}
          aria-label="Chọn kiểu scramble CFOP"
          disabled={switchingPreset}
          onClick={() => setScramblePresetOpen((v) => !v)}
          className={`min-h-8 rounded-full border px-3 py-1 font-mono-tabular text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 ${
            scramblePresetOpen
              ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-accent)] font-semibold'
              : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-border-strong)] text-[var(--color-accent)]'
          }`}
        >
          <span>{switchingPreset ? '...' : scramblePresetPillLabel}</span>
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform ${
              scramblePresetOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {scramblePresetOpen && (
          <div
            data-testid="scramble-preset-menu"
            role="listbox"
            aria-label="Danh sách kiểu scramble 3x3x3 CFOP"
            className="absolute left-1/2 -translate-x-1/2 top-full mt-2 z-40 w-[272px] sm:w-[296px] max-h-[62dvh] overflow-y-auto rounded-2xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-1.5 shadow-2xl text-left"
          >
            {CFOP_SCRAMBLE_GROUPS.map((group, groupIdx) => {
              const groupItems = CFOP_SCRAMBLE_PRESETS.filter((p) => p.group === group.id);
              return (
                <div
                  key={group.id}
                  className={
                    groupIdx > 0
                      ? 'mt-1.5 pt-1.5 border-t border-[var(--color-border)]/70'
                      : ''
                  }
                >
                  <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-disabled)]">
                    {group.label}
                  </p>
                  <div className="space-y-0.5">
                    {groupItems.map((preset) => {
                      const isActive =
                        activeSession?.scrambleType !== 'hand' &&
                        activeSession?.scrambleType !== 'custom' &&
                        activeScramblePreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          data-testid={`scramble-preset-option-${preset.id}`}
                          onClick={() => onSelectPreset(preset.id)}
                          className={`w-full min-h-10 px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                            isActive
                              ? 'bg-[var(--color-accent)]/15 text-[var(--color-foreground)]'
                              : 'text-[var(--color-foreground-secondary)] hover:bg-[var(--color-background)] hover:text-[var(--color-foreground)]'
                          }`}
                        >
                          <div className="min-w-0">
                            <p
                              className={`font-mono-tabular text-xs leading-tight ${
                                isActive
                                  ? 'font-semibold text-[var(--color-accent)]'
                                  : 'font-medium'
                              }`}
                            >
                              {preset.label}
                            </p>
                            <p className="text-[10.5px] text-[var(--color-muted-foreground)] truncate mt-0.5">
                              {preset.description}
                            </p>
                          </div>
                          {isActive && (
                            <Check className="h-3.5 w-3.5 text-[var(--color-accent)] shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={onNextScramble}
        aria-label="Scramble mới"
        className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg hover:bg-[var(--color-surface)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer transition-colors"
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}
