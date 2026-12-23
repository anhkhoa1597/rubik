import { memo, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { AlertTriangle, Eraser } from 'lucide-react';
import { Plus2Badge } from '../../components/Plus2Badge';
import type { SolveRecord } from '../../modules/storage-backup';
import { formatTimeMs, getEffectiveTimeMs } from './stats';

export interface SolveSidebarListProps {
  solves: readonly SolveRecord[];
  bestSingle: number | null;
  confirmClearSession: boolean;
  onToggleClear: () => void;
  onCancelClear: () => void;
  onOpenSolveDetail: (solveId: string) => void;
}

const ROW_HEIGHT_PX = 38;

/**
 * Virtualized desktop left solve sidebar list (scales cleanly to 5,000+ solves at 60fps
 * while keeping the exact Acubemy borderless fade aesthetic).
 */
export const SolveSidebarList = memo(function SolveSidebarList({
  solves,
  bestSingle,
  confirmClearSession,
  onToggleClear,
  onCancelClear,
  onOpenSolveDetail,
}: SolveSidebarListProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const rowVirtualizer = useVirtualizer({
    count: solves.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT_PX,
    overscan: 12,
    initialRect: { width: 220, height: 640 },
  });

  return (
    <div className="pt-2 overflow-hidden flex-1 flex flex-col">
      <div className="flex items-center justify-between px-2.5 pb-2">
        <div className="grid grid-cols-[58px_1fr] gap-x-2.5 font-mono-tabular text-xs uppercase tracking-wider text-[var(--color-disabled)]">
          <span>TPS</span>
          <span>TIME</span>
        </div>
        {solves.length > 0 && (
          <button
            type="button"
            data-testid="sidebar-clear-solves-btn"
            title="Xóa toàn bộ lượt giải trong session hiện tại"
            onClick={onToggleClear}
            onMouseLeave={onCancelClear}
            className={`min-h-7 px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer ${
              confirmClearSession
                ? 'bg-[var(--color-destructive)] text-white font-semibold'
                : 'text-[var(--color-disabled)] hover:text-[var(--color-destructive-text)] hover:bg-[var(--color-destructive)]/10'
            }`}
          >
            <Eraser className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{confirmClearSession ? `Xóa ${solves.length}?` : 'Xóa hết'}</span>
          </button>
        )}
      </div>

      <div
        ref={scrollRef}
        data-testid="sidebar-solve-list"
        className="max-h-[calc(100dvh-165px)] overflow-y-auto pr-1 pb-6 no-scrollbar [mask-image:linear-gradient(to_bottom,black_84%,transparent_100%)]"
      >
        {solves.length === 0 ? (
          <p className="py-10 px-2.5 text-center text-sm text-[var(--color-muted-foreground)]">
            Chưa có lượt giải nào.
          </p>
        ) : (
          <div
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {rowVirtualizer.getVirtualItems().map((vRow) => {
              const s = solves[vRow.index]!;
              const eff = getEffectiveTimeMs(s);
              const isPb = bestSingle !== null && Number.isFinite(eff) && eff === bestSingle;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onOpenSolveDetail(s.id)}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${ROW_HEIGHT_PX}px`,
                    transform: `translateY(${vRow.start}px)`,
                  }}
                  className="grid grid-cols-[58px_1fr] gap-x-2.5 items-center px-2.5 rounded-lg text-left font-mono-tabular text-sm hover:bg-[var(--color-surface)] transition-colors cursor-pointer"
                >
                  <span className="text-[var(--color-disabled)]">
                    {s.tps !== null ? s.tps.toFixed(2) : '-'}
                  </span>
                  <span className="flex items-center gap-1.5 min-w-0">
                    {s.penalty === 'dnf' ? (
                      <span className="inline-flex items-center gap-1">
                        <span className="rounded bg-[var(--color-destructive)] px-1 py-0.5 text-[9px] font-bold text-white">
                          DNF
                        </span>
                        <span className="text-[var(--color-muted-foreground)]">
                          ({formatTimeMs(s.timeMs)})
                        </span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <span
                          className={
                            isPb
                              ? 'text-[var(--color-accent)] font-semibold'
                              : 'text-[var(--color-foreground)]'
                          }
                        >
                          {formatTimeMs(s.timeMs)}
                        </span>
                        {s.penalty === '+2' && <Plus2Badge size="xs" />}
                      </span>
                    )}
                    {isPb && (
                      <span className="text-[10px] font-semibold text-[var(--color-accent)]">
                        PB
                      </span>
                    )}
                    {s.habitDriftCount > 0 && (
                      <AlertTriangle
                        className="h-3.5 w-3.5 text-[var(--color-destructive)] shrink-0"
                        aria-label="Có lỗi quán tính"
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
});
