import { ArrowUpRight } from 'lucide-react';
import type { DirectionId } from '../../modules/cube-engine';
import { F2lSlotColorIcon } from './solveAnalysisBadges';
import type { StepColumnEntry } from './solveAnalysisUtils';

export interface StepAnalysisMatrixProps {
  visibleOnMobile: boolean;
  stepColumns: readonly StepColumnEntry[];
  activePhaseIdx: number;
  totalRecogMs: number;
  totalExecMs: number;
  recogPct: number;
  execPct: number;
  runningMs: number;
  totalTurns: number;
  overallTps: string;
  onSelectPhase: (startMoveIdx: number) => void;
  onOpenCase: (caseId: string, direction?: DirectionId) => void;
}

export function StepAnalysisMatrix({
  visibleOnMobile,
  stepColumns,
  activePhaseIdx,
  totalRecogMs,
  totalExecMs,
  recogPct,
  execPct,
  runningMs,
  totalTurns,
  overallTps,
  onSelectPhase,
  onOpenCase,
}: StepAnalysisMatrixProps) {
  return (
    <div
      data-testid="step-analysis-matrix"
      className={`${visibleOnMobile ? 'block' : 'hidden md:block'} space-y-3`}
    >
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-[var(--color-muted-foreground)]">
          Chạm cột bước bất kỳ để tua nhanh Replay
        </span>
        <span className="rounded-full border border-[var(--color-border)] bg-[#111316] px-3.5 py-1 font-mono-tabular text-xs font-medium text-[var(--color-foreground)]">
          CFOP
        </span>
      </div>

      <div className="relative flex rounded-2xl border border-[var(--color-border)]/80 bg-[#111316] overflow-hidden">
        {/* Sticky Left Column: Metric Names */}
        <div className="w-[122px] md:w-[136px] shrink-0 bg-[#111316] border-r border-[var(--color-border)]/60 z-10 flex flex-col">
          <div className="h-[68px] px-3.5 flex flex-col justify-center">
            <span className="font-mono-tabular text-sm font-semibold leading-tight text-[var(--color-disabled)]">
              step
            </span>
            <span className="font-mono-tabular text-sm font-semibold leading-tight text-[var(--color-disabled)]">
              analysis
            </span>
          </div>
          <div className="divide-y divide-[var(--color-border)]/45 border-t border-[var(--color-border)]/45 font-mono-tabular text-[11px] tracking-wider text-[var(--color-muted-foreground)]">
            <div className="h-11 px-3.5 flex items-center">RECOGNITION</div>
            <div className="h-11 px-3.5 flex items-center">EXECUTION</div>
            <div className="h-11 px-3.5 flex items-center">STEP TIME</div>
            <div className="h-11 px-3.5 flex items-center">TOTAL TIME</div>
            <div className="h-11 px-3.5 flex items-center">TURNS</div>
            <div className="h-11 px-3.5 flex items-center">TPS</div>
          </div>
        </div>

        {/* Horizontally Scrollable Per-Step Columns + Final TOTAL Column */}
        <div className="flex-1 overflow-x-auto flex py-1.5 px-1.5 gap-1">
          {stepColumns.map((col) => {
            const isActive = col.idx === activePhaseIdx;
            const isSlot = col.phase.phase.startsWith('F2L');
            const slotNum = isSlot ? col.phase.phase.replace('F2L-', '') : '';
            const colHeading = isSlot
              ? col.phase.phaseMerged
                ? `SLOT ${slotNum}+`
                : `SLOT ${slotNum}`
              : col.phase.phase === 'Cross' && col.phase.phaseMerged
                ? 'X-CROSS'
                : col.phase.phase.toUpperCase();

            return (
              <div
                key={col.key}
                data-testid={`step-col-${col.phase.phase}`}
                data-active={isActive ? 'true' : 'false'}
                onClick={() => onSelectPhase(col.phase.startMoveIdx)}
                className={`min-w-[92px] md:min-w-[88px] flex-1 shrink-0 rounded-2xl flex flex-col text-center transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#1E2126] ring-1 ring-white/8'
                    : 'hover:bg-[var(--color-surface)]/80'
                }`}
              >
                {/* Step Column Header */}
                <div className="h-[64px] px-2 flex flex-col items-center justify-center gap-1.5">
                  <span className="inline-flex items-center gap-1.5 font-mono-tabular text-xs font-semibold text-[var(--color-foreground)] whitespace-nowrap">
                    {isSlot && <F2lSlotColorIcon colors={col.phase.slotColors} />}
                    <span>{colHeading}</span>
                  </span>
                  {col.shortCaseName && col.phase.caseId ? (
                    <button
                      type="button"
                      data-testid={`case-link-step-${col.phase.phase}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenCase(col.phase.caseId!, col.phase.direction);
                      }}
                      title={`Mở công thức ${col.shortCaseName}`}
                      aria-label={`Mở công thức ${col.shortCaseName}`}
                      className="group inline-flex items-center gap-0.5 rounded-full bg-[var(--color-surface-3)] hover:bg-[var(--color-accent)]/20 border border-white/[0.06] hover:border-[var(--color-accent)]/45 px-2 py-0.5 font-mono-tabular text-[10px] text-[var(--color-foreground-secondary)] hover:text-[var(--color-accent)] max-w-[96px] cursor-pointer transition-colors"
                    >
                      <span className="truncate">{col.shortCaseName}</span>
                      <ArrowUpRight
                        className="h-2.5 w-2.5 shrink-0 opacity-55 group-hover:opacity-100 transition-opacity"
                        aria-hidden="true"
                      />
                    </button>
                  ) : col.shortCaseName ? (
                    <span className="rounded-full bg-[var(--color-surface-3)] px-2 py-0.5 font-mono-tabular text-[10px] text-[var(--color-foreground-secondary)] max-w-[92px] truncate">
                      {col.shortCaseName}
                    </span>
                  ) : null}
                </div>

                {/* 6 Metric Cells */}
                <div className="divide-y divide-[var(--color-border)]/45 border-t border-[var(--color-border)]/45 font-mono-tabular text-sm text-[var(--color-foreground)]">
                  <div className="h-11 px-2 flex items-center justify-center">
                    {col.isCross ? '-' : (col.recogMs / 1000).toFixed(2)}
                  </div>
                  <div className="h-11 px-2 flex items-center justify-center">
                    {(col.execMs / 1000).toFixed(2)}
                  </div>
                  <div className="h-11 px-2 flex items-center justify-center">
                    {(col.phase.durationMs / 1000).toFixed(2)}
                  </div>
                  <div className="h-11 px-2 flex items-center justify-center text-[var(--color-foreground-secondary)]">
                    {(col.cumulativeMs / 1000).toFixed(2)}
                  </div>
                  <div className="h-11 px-2 flex items-center justify-center">
                    {col.phase.stm}
                  </div>
                  <div className="h-11 px-2 flex items-center justify-center">
                    {col.phase.tps.toFixed(2)}
                  </div>
                </div>
              </div>
            );
          })}

          {/* Final TOTAL Column (with Recognition% and Execution%) */}
          <div
            data-testid="step-col-TOTAL"
            className="min-w-[128px] shrink-0 rounded-2xl flex flex-col text-center border-l border-[var(--color-border)]/50 pl-1"
          >
            <div className="h-[64px] px-2 flex items-center justify-center">
              <span className="font-mono-tabular text-xs font-semibold tracking-wider text-[var(--color-foreground)]">
                TOTAL
              </span>
            </div>
            <div className="divide-y divide-[var(--color-border)]/45 border-t border-[var(--color-border)]/45 font-mono-tabular text-sm text-[var(--color-foreground)]">
              <div className="h-11 px-2 flex items-center justify-center gap-1 whitespace-nowrap">
                <span>{(totalRecogMs / 1000).toFixed(2)}</span>
                <span className="text-xs text-[var(--color-muted-foreground)]">
                  ({recogPct}%)
                </span>
              </div>
              <div className="h-11 px-2 flex items-center justify-center gap-1 whitespace-nowrap">
                <span>{(totalExecMs / 1000).toFixed(2)}</span>
                <span className="text-xs text-[var(--color-muted-foreground)]">
                  ({execPct}%)
                </span>
              </div>
              <div className="h-11 px-2 flex items-center justify-center font-semibold">
                {(runningMs / 1000).toFixed(2)}
              </div>
              <div className="h-11 px-2 flex items-center justify-center font-semibold">
                {(runningMs / 1000).toFixed(2)}
              </div>
              <div className="h-11 px-2 flex items-center justify-center font-semibold">
                {totalTurns}
              </div>
              <div className="h-11 px-2 flex items-center justify-center font-semibold text-[var(--color-accent)]">
                {overallTps}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
