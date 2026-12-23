import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { type AggregateCfopBreakdown, type AggregatePhaseSegment } from './stats';

interface CfopPhaseBarProps {
  cfop: AggregateCfopBreakdown;
  /** Tooltip opens upward on Playground (over cube/timer) and downward inside AverageStatsModal (over chart). */
  tooltipPlacement?: 'top' | 'bottom';
  /** Format Turns as integer for single-solve Playground view, or 1-decimal for multi-solve averages. */
  isSingleSolve?: boolean;
  /** Optional click handler to open full Solve Analysis & 3D Replay drawer (used on Playground). */
  onOpenDetail?: () => void;
  className?: string;
}

function getPhaseColors(
  group: AggregatePhaseSegment['group'],
  slotIdx = 0,
): { recog: string; exec: string } {
  if (group === 'Cross') {
    return { recog: 'var(--cfop-cross-recog)', exec: 'var(--cfop-cross)' };
  }
  if (group === 'F2L') {
    return {
      recog: 'var(--cfop-f2l-recog)',
      exec: slotIdx % 2 === 0 ? 'var(--cfop-f2l)' : 'var(--cfop-f2l-alt)',
    };
  }
  if (group === 'OLL') {
    return { recog: 'var(--cfop-oll-recog)', exec: 'var(--cfop-oll)' };
  }
  return { recog: 'var(--cfop-pll-recog)', exec: 'var(--cfop-pll)' };
}

function formatTurnsVal(turns: number | null, isSingleSolve: boolean): string {
  if (turns === null) return '-';
  return isSingleSolve ? String(Math.round(turns)) : turns.toFixed(1);
}

/**
 * Interactive Acubemy-style 4-stage CFOP Phase Breakdown Bar.
 * - Renders dual-tone Recognition (darker left slice) + Execution (brighter right slice) inside every segment.
 * - Hovering (Desktop) or tapping (Mobile) any segment (`Cross`, `F2L Slot 1..4`, `OLL`, `PLL`) opens
 *   a rich floating tooltip with Total Time, Recognition, Execution, TPS, Turns, Percentage, and F2L Totals.
 */
export function CfopPhaseBar({
  cfop,
  tooltipPlacement = 'top',
  isSingleSolve = false,
  onOpenDetail,
  className = '',
}: CfopPhaseBarProps) {
  const [hoveredPhase, setHoveredPhase] = useState<AggregatePhaseSegment['id'] | null>(null);
  const [tooltipLeftPct, setTooltipLeftPct] = useState<number>(50);

  const activeSegment: AggregatePhaseSegment | null = (() => {
    if (!hoveredPhase) return null;
    if (hoveredPhase === 'Cross') return cfop.cross;
    if (hoveredPhase === 'OLL') return cfop.oll;
    if (hoveredPhase === 'PLL') return cfop.pll;
    return cfop.f2lSlots.find((s) => s.id === hoveredPhase) ?? null;
  })();

  // Build ordered visible stages (omits 0ms skipped phases like PLL/OLL skip so labels
  // NEVER drift over neighboring bars and the pill's left/right rounded ends stay exact!)
  type StageKey = 'Cross' | 'F2L' | 'OLL' | 'PLL';
  const allStages: readonly {
    key: StageKey;
    label: string;
    totalMs: number;
    segment?: AggregatePhaseSegment;
  }[] = [
    { key: 'Cross', label: 'CROSS', totalMs: cfop.cross.totalMs, segment: cfop.cross },
    { key: 'F2L', label: 'F2L', totalMs: cfop.f2lTotal.totalMs },
    { key: 'OLL', label: 'OLL', totalMs: cfop.oll.totalMs, segment: cfop.oll },
    { key: 'PLL', label: 'PLL', totalMs: cfop.pll.totalMs, segment: cfop.pll },
  ];
  const visibleStages = allStages.filter((s) => s.totalMs > 0);
  const effectiveStages = visibleStages.length > 0 ? visibleStages : allStages;
  const visibleTotalMs = Math.max(
    1,
    effectiveStages.reduce((sum, s) => sum + s.totalMs, 0),
  );

  // Precompute horizontal center % of each segment so Desktop tooltip anchors right over the hovered phase
  const centerByPhase: Record<AggregatePhaseSegment['id'], number> = {
    Cross: 10,
    'F2L-1': 30,
    'F2L-2': 42,
    'F2L-3': 54,
    'F2L-4': 66,
    OLL: 80,
    PLL: 92,
  };
  let cursorPct = 0;
  for (const st of effectiveStages) {
    const wPct = (st.totalMs / visibleTotalMs) * 100;
    if (st.key === 'F2L') {
      let slotCursor = cursorPct;
      const visibleSlots = cfop.f2lSlots.filter((sl) => sl.totalMs > 0);
      const slotSum = Math.max(
        1,
        visibleSlots.reduce((sum, sl) => sum + sl.totalMs, 0),
      );
      for (const slot of visibleSlots) {
        const sw = (slot.totalMs / slotSum) * wPct;
        centerByPhase[slot.id] = slotCursor + sw * 0.5;
        slotCursor += sw;
      }
    } else {
      centerByPhase[st.key] = cursorPct + wPct * 0.5;
    }
    cursorPct += wPct;
  }

  const activatePhase = (id: AggregatePhaseSegment['id']) => {
    setHoveredPhase(id);
    setTooltipLeftPct(Math.min(78, Math.max(22, centerByPhase[id])));
  };

  const handleSegmentClick = (id: AggregatePhaseSegment['id'], isTouch: boolean) => {
    if (isTouch) {
      if (hoveredPhase === id) {
        setHoveredPhase(null);
      } else {
        activatePhase(id);
      }
      return;
    }
    if (onOpenDetail) {
      onOpenDetail();
    } else {
      setHoveredPhase((prev) => (prev === id ? null : id));
      setTooltipLeftPct(Math.min(78, Math.max(22, centerByPhase[id])));
    }
  };

  const renderDualFill = (
    seg: AggregatePhaseSegment,
    slotIdx = 0,
    roundedCls = '',
  ) => {
    const colors = getPhaseColors(seg.group, slotIdx);
    const recogPct =
      seg.totalMs > 0 ? Math.min(92, Math.max(0, (seg.recogMs / seg.totalMs) * 100)) : 0;
    return (
      <span className={`flex h-full w-full overflow-hidden ${roundedCls}`}>
        {recogPct > 1 && (
          <span
            style={{ width: `${recogPct}%`, backgroundColor: colors.recog }}
            className="h-full shrink-0"
          />
        )}
        <span style={{ backgroundColor: colors.exec }} className="h-full flex-1" />
      </span>
    );
  };

  const tooltipPositionCls =
    tooltipPlacement === 'top'
      ? 'absolute bottom-full mb-2.5 left-1/2 -translate-x-1/2 w-[min(320px,calc(100vw-28px))] sm:w-64 sm:mb-3'
      : 'mb-2.5 sm:mb-0 sm:absolute sm:top-full sm:mt-2.5 sm:-translate-x-1/2 w-full sm:w-64';

  return (
    <div
      className={`relative w-full ${className}`}
      onMouseLeave={() => setHoveredPhase(null)}
    >
      {/* Floating Acubemy Phase Tooltip (floats cleanly upward on Playground on BOTH Mobile & Desktop; inline/downward inside AverageStatsModal) */}
      {activeSegment && (
        <div
          data-testid="avg-phase-tooltip"
          style={
            tooltipPlacement === 'top'
              ? {
                  // On sm+ anchor over the hovered segment; on Mobile stays centered via Tailwind left-1/2
                  ['--tip-left' as string]: `${tooltipLeftPct}%`,
                }
              : { left: `${tooltipLeftPct}%` }
          }
          className={`${tooltipPositionCls} ${
            tooltipPlacement === 'top' ? 'sm:left-[var(--tip-left)]' : ''
          } z-30 rounded-2xl border border-[var(--color-border-strong)] bg-[#14171A]/98 p-3.5 shadow-2xl text-xs font-mono-tabular text-left ${
            onOpenDetail ? '' : 'sm:pointer-events-none'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <p className="text-sm font-sans font-semibold text-[var(--color-foreground)]">
              {activeSegment.label}
            </p>
            <div className="flex items-center gap-1.5 sm:hidden">
              {onOpenDetail && (
                <button
                  type="button"
                  onClick={onOpenDetail}
                  className="min-h-8 px-2.5 rounded-full bg-[var(--color-accent)]/15 inline-flex items-center gap-0.5 text-xs font-sans font-medium text-[var(--color-accent)] cursor-pointer"
                >
                  <span>Phân tích</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setHoveredPhase(null)}
                aria-label="Đóng chi tiết phase"
                className="min-h-8 min-w-8 rounded-full bg-[var(--color-surface-elevated)] inline-flex items-center justify-center text-xs text-[var(--color-muted-foreground)] cursor-pointer"
              >
                ×
              </button>
            </div>
          </div>

          <div className="space-y-1 text-[var(--color-muted-foreground)]">
            <div className="flex justify-between">
              <span>Total Time:</span>
              <span className="text-[var(--color-foreground)] font-medium">
                {(activeSegment.totalMs / 1000).toFixed(2)}s
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: getPhaseColors(activeSegment.group).recog }}
                />
                <span>Recognition:</span>
              </span>
              <span className="text-[var(--color-foreground)]">
                {(activeSegment.recogMs / 1000).toFixed(2)}s
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: getPhaseColors(activeSegment.group, 1).exec }}
                />
                <span>Execution:</span>
              </span>
              <span className="text-[var(--color-foreground)]">
                {(activeSegment.execMs / 1000).toFixed(2)}s
              </span>
            </div>
            {activeSegment.tps !== null && (
              <div className="flex justify-between">
                <span>TPS:</span>
                <span className="text-[var(--color-foreground)]">
                  {activeSegment.tps.toFixed(2)}
                </span>
              </div>
            )}
            {activeSegment.turns !== null && (
              <div className="flex justify-between">
                <span>Turns:</span>
                <span className="text-[var(--color-foreground)]">
                  {formatTurnsVal(activeSegment.turns, isSingleSolve)}
                </span>
              </div>
            )}
            <div className="flex justify-between">
              <span>Percentage:</span>
              <span className="text-[var(--color-foreground)]">
                {activeSegment.pct.toFixed(1)}%
              </span>
            </div>
          </div>

          {activeSegment.group === 'F2L' && (
            <div className="mt-2.5 pt-2 border-t border-[var(--color-border)] space-y-1 text-[var(--color-muted-foreground)]">
              <p className="font-sans text-xs font-medium text-[var(--color-foreground-secondary)] mb-1">
                F2L Totals:
              </p>
              <div className="flex justify-between">
                <span>Total Time:</span>
                <span className="text-[var(--color-foreground)]">
                  {(cfop.f2lTotal.totalMs / 1000).toFixed(2)}s
                </span>
              </div>
              <div className="flex justify-between">
                <span>Total Recognition:</span>
                <span className="text-[var(--color-foreground)]">
                  {(cfop.f2lTotal.recogMs / 1000).toFixed(2)}s
                </span>
              </div>
              {cfop.f2lTotal.tps !== null && (
                <div className="flex justify-between">
                  <span>Total TPS:</span>
                  <span className="text-[var(--color-foreground)]">
                    {cfop.f2lTotal.tps.toFixed(2)}
                  </span>
                </div>
              )}
              {cfop.f2lTotal.turns !== null && (
                <div className="flex justify-between">
                  <span>Total Turns:</span>
                  <span className="text-[var(--color-foreground)]">
                    {formatTurnsVal(cfop.f2lTotal.turns, isSingleSolve)}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span>Percentage:</span>
                <span className="text-[var(--color-foreground)]">
                  {cfop.f2lTotal.pct.toFixed(1)}%
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Unified Stage Columns: each visible stage owns its timestamp, colored bar segment, and label
          in ONE flex column so timestamps & labels are 100% locked directly over their exact bar! */}
      <div className="flex w-full gap-0.5">
        {effectiveStages.map((stage, stageIdx) => {
          const isFirst = stageIdx === 0;
          const isLast = stageIdx === effectiveStages.length - 1;
          const weight = Math.max(0.01, stage.totalMs / visibleTotalMs);
          const roundCls = `${isFirst ? 'rounded-l-full' : ''} ${isLast ? 'rounded-r-full' : ''}`.trim();

          return (
            <div
              key={stage.key}
              style={{ flex: `${weight} 1 0%` }}
              className="min-w-[40px] flex flex-col items-stretch"
            >
              {/* Timestamp directly centered above this stage's bar */}
              <span className="font-mono-tabular text-xs sm:text-sm text-[var(--color-foreground-secondary)] text-center whitespace-nowrap mb-1.5 leading-none">
                {(stage.totalMs / 1000).toFixed(2)}
              </span>

              {/* Dual-Tone Bar Segment (generous 34px touch target over sleek 10px pill) */}
              <div className="relative h-2.5 w-full flex gap-0.5">
                {stage.key === 'F2L' ? (
                  (() => {
                    const visibleSlots = cfop.f2lSlots.filter((sl) => sl.totalMs > 0);
                    const slotsToRender = visibleSlots.length > 0 ? visibleSlots : cfop.f2lSlots;
                    const slotSum = Math.max(
                      1,
                      slotsToRender.reduce((sum, sl) => sum + sl.totalMs, 0),
                    );
                    return slotsToRender.map((slot, i) => {
                      const slotRound = `${isFirst && i === 0 ? 'rounded-l-full' : ''} ${
                        isLast && i === slotsToRender.length - 1 ? 'rounded-r-full' : ''
                      }`.trim();
                      return (
                        <button
                          key={slot.id}
                          type="button"
                          aria-label={
                            isSingleSolve
                              ? `Chi tiết ${slot.label}`
                              : `Chi tiết trung bình ${slot.label}`
                          }
                          onMouseEnter={() => activatePhase(slot.id)}
                          onFocus={() => activatePhase(slot.id)}
                          onClick={(e) =>
                            handleSegmentClick(
                              slot.id,
                              e.detail === 0 ? false : window.innerWidth < 640,
                            )
                          }
                          style={{ width: `${(slot.totalMs / slotSum) * 100}%` }}
                          className={`py-3 -my-3 flex items-center cursor-pointer transition-opacity ${
                            hoveredPhase && hoveredPhase !== slot.id ? 'opacity-45' : 'opacity-100'
                          }`}
                        >
                          <span className="block h-2.5 w-full">
                            {renderDualFill(slot, i, slotRound)}
                          </span>
                        </button>
                      );
                    });
                  })()
                ) : (
                  <button
                    type="button"
                    aria-label={
                      isSingleSolve
                        ? `Chi tiết ${stage.key}`
                        : `Chi tiết trung bình ${stage.key}`
                    }
                    onMouseEnter={() => activatePhase(stage.key as AggregatePhaseSegment['id'])}
                    onFocus={() => activatePhase(stage.key as AggregatePhaseSegment['id'])}
                    onClick={(e) =>
                      handleSegmentClick(
                        stage.key as AggregatePhaseSegment['id'],
                        e.detail === 0 ? false : window.innerWidth < 640,
                      )
                    }
                    className={`w-full py-3 -my-3 flex items-center cursor-pointer transition-opacity ${
                      hoveredPhase && hoveredPhase !== stage.key ? 'opacity-45' : 'opacity-100'
                    }`}
                  >
                    <span className="block h-2.5 w-full">
                      {stage.segment && renderDualFill(stage.segment, 0, roundCls)}
                    </span>
                  </button>
                )}
              </div>

              {/* Stage label directly centered below this stage's bar */}
              <span className="font-mono-tabular text-[11px] sm:text-xs uppercase tracking-wider text-[var(--color-disabled)] text-center whitespace-nowrap mt-1.5 leading-none">
                {stage.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
