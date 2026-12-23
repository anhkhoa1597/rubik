import { useEffect, useMemo, useState } from 'react';
import { Plus2Badge } from '../../components/Plus2Badge';
import { Check, Share2, X } from 'lucide-react';
import {
  type SolveDetailRecord,
  type SolveRecord,
  type TrainerDb,
} from '../../modules/storage-backup';
import {
  computeAggregateCfopBreakdown,
  extractAverageWindow,
  formatAverageShareText,
  formatRelativeDateVi,
  formatTimeMs,
  type StatKey,
  type StatKind,
} from './stats';
import { useAppStore } from '../../stores/useAppStore';
import { CfopPhaseBar } from './CfopPhaseBar';

interface AverageStatsModalProps {
  db: TrainerDb;
  solves: readonly SolveRecord[];
  sessionName: string;
  selection: { key: StatKey; kind: StatKind } | null;
  onClose: () => void;
  onSelectSolve: (solveId: string) => void;
  onCopyShare: (text: string) => void;
}

interface ChartPoint {
  x: number;
  y: number;
  idx: number;
  solveId: string;
  effectiveMs: number;
  timestamp: number;
  label: string;
}

/**
 * Generates a smooth monotone/Catmull-Rom cubic Bezier SVG path matching Acubemy's orange spline chart.
 */
function buildSmoothSplinePath(pts: readonly ChartPoint[]): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0]!.x.toFixed(1)} ${pts[0]!.y.toFixed(1)}`;
  let d = `M ${pts[0]!.x.toFixed(1)} ${pts[0]!.y.toFixed(1)}`;
  const tension = 0.24;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[Math.min(pts.length - 1, i + 2)]!;
    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const cp1y = p1.y + (p2.y - p0.y) * tension;
    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const cp2y = p2.y - (p3.y - p1.y) * tension;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export function AverageStatsModal({
  db,
  solves,
  sessionName,
  selection,
  onClose,
  onSelectSolve,
  onCopyShare,
}: AverageStatsModalProps) {
  const [detailsMap, setDetailsMap] = useState<Map<string, SolveDetailRecord>>(() => new Map());
  const [hoveredChartIdx, setHoveredChartIdx] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  const windowData = useMemo(
    () => (selection ? extractAverageWindow(solves, selection.key, selection.kind) : null),
    [solves, selection],
  );

  const incognitoDetails = useAppStore((s) => s.incognitoDetails);

  // Batch-load SolveDetailRecords for all solves in the selected window from IndexedDB (falling back to RAM for Incognito)
  useEffect(() => {
    if (!windowData) return;
    let cancelled = false;
    const ids = windowData.solvesChronological.map((item) => item.solve.id);
    void db.solveDetails
      .bulkGet(ids)
      .then((records) => {
        if (cancelled) return;
        const map = new Map<string, SolveDetailRecord>();
        for (const rec of records) {
          if (rec) map.set(rec.solveId, rec);
        }
        for (const id of ids) {
          if (!map.has(id) && incognitoDetails[id]) {
            map.set(id, incognitoDetails[id]!);
          }
        }
        setDetailsMap(map);
      })
      .catch(() => {
        if (!cancelled) {
          const map = new Map<string, SolveDetailRecord>();
          for (const id of ids) {
            if (incognitoDetails[id]) map.set(id, incognitoDetails[id]!);
          }
          setDetailsMap(map);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [db, windowData, incognitoDetails]);

  // Reset transient hover states when modal selection changes
  useEffect(() => {
    setHoveredChartIdx(null);
    setCopied(false);
  }, [selection]);

  // Close on Escape
  useEffect(() => {
    if (!selection) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selection, onClose]);

  const cfop = useMemo(() => {
    if (!windowData) return null;
    return computeAggregateCfopBreakdown(
      windowData.solvesChronological.map((i) => i.solve),
      detailsMap,
    );
  }, [windowData, detailsMap]);

  const chartGeometry = useMemo(() => {
    if (!windowData) return { points: [] as ChartPoint[], linePath: '', areaPath: '' };
    const width = 520;
    const height = 180;
    const padX = 12;
    const padY = 16;

    const finiteItems = windowData.solvesChronological.filter((i) => Number.isFinite(i.effectiveMs));
    if (finiteItems.length === 0) return { points: [] as ChartPoint[], linePath: '', areaPath: '' };

    const times = finiteItems.map((i) => i.effectiveMs);
    const min = Math.min(...times);
    const max = Math.max(...times);
    const range = Math.max(120, max - min);
    const n = finiteItems.length;

    const points: ChartPoint[] = finiteItems.map((item, k) => {
      const x = n === 1 ? width / 2 : padX + (k / (n - 1)) * (width - padX * 2);
      const y = height - padY - ((item.effectiveMs - min) / range) * (height - padY * 2);
      return {
        x,
        y,
        idx: item.index1Based - 1,
        solveId: item.solve.id,
        effectiveMs: item.effectiveMs,
        timestamp: item.solve.timestamp,
        label: formatTimeMs(item.effectiveMs),
      };
    });

    const linePath = buildSmoothSplinePath(points);
    const first = points[0]!;
    const last = points[points.length - 1]!;
    const areaPath =
      points.length >= 2
        ? `${linePath} L ${last.x.toFixed(1)} ${height} L ${first.x.toFixed(1)} ${height} Z`
        : '';

    return { points, linePath, areaPath };
  }, [windowData]);

  if (!selection || !windowData) return null;

  const activePoint =
    hoveredChartIdx !== null
      ? chartGeometry.points.find((p) => p.idx === hoveredChartIdx) ?? null
      : null;

  const updateChartHoverFromClientX = (svgEl: SVGSVGElement, clientX: number) => {
    const rect = svgEl.getBoundingClientRect();
    const relX = ((clientX - rect.left) / Math.max(1, rect.width)) * 520;
    let nearest = chartGeometry.points[0]!;
    let bestDist = Math.abs(nearest.x - relX);
    for (const pt of chartGeometry.points) {
      const d = Math.abs(pt.x - relX);
      if (d < bestDist) {
        bestDist = d;
        nearest = pt;
      }
    }
    setHoveredChartIdx(nearest.idx);
  };

  const handleShare = () => {
    const text = formatAverageShareText(windowData, sessionName);
    onCopyShare(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="avg-stats-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        data-testid="average-stats-modal"
        className="relative w-full max-w-[940px] max-h-[88dvh] overflow-y-auto rounded-3xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-4 sm:p-8 shadow-2xl"
      >
        {/* Top Header */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h2
                id="avg-stats-modal-title"
                className="font-mono-tabular text-3xl sm:text-4xl font-semibold tracking-tight text-[var(--color-muted-foreground)]"
              >
                {windowData.label}
              </h2>
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono-tabular text-xs font-semibold uppercase ${
                  windowData.kind === 'best'
                    ? 'border border-[var(--color-accent)]/40 bg-[var(--color-accent)]/15 text-[var(--color-accent)]'
                    : 'border border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)]'
                }`}
              >
                {windowData.kind === 'best' ? 'BEST' : 'NOW'}
              </span>
            </div>
            <p className="mt-1 text-sm text-[var(--color-muted-foreground)]">
              Session – {sessionName}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng thống kê trung bình"
            className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-full bg-[var(--color-surface-elevated)] hover:bg-[var(--color-muted)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 2-Column Body: Left Window Solve List | Right Summary + Phase Bar + Chart */}
        <div className="mt-6 grid grid-cols-1 md:grid-cols-[270px_1fr] gap-6 md:gap-8 items-start">
          {/* LEFT: Scrollable Solve List (# | TIME | TPS | TURNS) */}
          <div className="min-w-0">
            <div className="grid grid-cols-[28px_1fr_52px_52px] gap-x-2 px-2 pb-2.5 font-mono-tabular text-xs uppercase tracking-wider text-[var(--color-disabled)]">
              <span>#</span>
              <span>TIME</span>
              <span className="text-right">TPS</span>
              <span className="text-right">TURNS</span>
            </div>

            <div className="max-h-[240px] md:max-h-[468px] overflow-y-auto pr-1 space-y-0.5 no-scrollbar">
              {windowData.solvesChronological.map((item) => {
                const isHovered = hoveredChartIdx === item.index1Based - 1;
                const rawTime =
                  item.solve.penalty === 'dnf'
                    ? 'DNF'
                    : formatTimeMs(item.solve.timeMs);
                const displayTime = item.trimRole !== 'counted' ? `(${rawTime})` : rawTime;
                const timeCls =
                  item.trimRole === 'best'
                    ? 'text-[var(--color-optimal-text)]'
                    : item.trimRole === 'worst'
                      ? 'text-[var(--color-destructive-text)]'
                      : 'text-[var(--color-foreground)]';

                return (
                  <button
                    key={item.solve.id}
                    type="button"
                    onClick={() => onSelectSolve(item.solve.id)}
                    onMouseEnter={() => setHoveredChartIdx(item.index1Based - 1)}
                    onMouseLeave={() => setHoveredChartIdx(null)}
                    className={`w-full min-h-9 grid grid-cols-[28px_1fr_52px_52px] gap-x-2 items-center px-2 py-1.5 rounded-lg text-left font-mono-tabular text-sm transition-colors cursor-pointer ${
                      isHovered
                        ? 'bg-[var(--color-surface-elevated)]'
                        : 'hover:bg-[var(--color-surface-elevated)]/70'
                    }`}
                  >
                    <span className="text-[var(--color-disabled)]">{item.index1Based}</span>
                    <span className={`font-medium inline-flex items-center gap-1.5 ${timeCls}`}>
                      <span>{displayTime}</span>
                      {item.solve.penalty === '+2' && <Plus2Badge size="xs" />}
                    </span>
                    <span className="text-right text-[var(--color-foreground-secondary)]">
                      {item.solve.tps !== null ? item.solve.tps.toFixed(2) : '-'}
                    </span>
                    <span className="text-right text-[var(--color-foreground-secondary)]">
                      {item.solve.stm !== null ? item.solve.stm : '-'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* RIGHT: 5-Stat Top Row + Interactive CFOP Phase Bar + Smooth Trend Chart */}
          <div className="min-w-0 flex flex-col gap-6 sm:gap-7">
            {/* 5-Column Metric Strip (crisp cards on Mobile, hairline dividers on Desktop) */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 sm:gap-0 sm:divide-x sm:divide-[var(--color-border)]">
              <div className="rounded-xl bg-[var(--color-background)]/60 p-2.5 sm:rounded-none sm:bg-transparent sm:p-0 sm:pr-4">
                <p className="text-xs text-[var(--color-disabled)]">Time</p>
                <p
                  data-testid="avg-modal-time"
                  className="mt-1 sm:mt-1.5 font-mono-tabular text-2xl sm:text-[26px] font-medium text-[var(--color-foreground)] leading-tight"
                >
                  {formatTimeMs(windowData.averageMs)}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--color-background)]/60 p-2.5 sm:rounded-none sm:bg-transparent sm:p-0 sm:px-4">
                <p className="text-xs text-[var(--color-disabled)]">TPS</p>
                <p className="mt-1 sm:mt-1.5 font-mono-tabular text-2xl sm:text-[26px] font-medium text-[var(--color-foreground)] leading-tight">
                  {windowData.avgTps !== null ? windowData.avgTps.toFixed(2) : '-'}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--color-background)]/60 p-2.5 sm:rounded-none sm:bg-transparent sm:p-0 sm:px-4">
                <p className="text-xs text-[var(--color-disabled)]">Turns</p>
                <p className="mt-1 sm:mt-1.5 font-mono-tabular text-2xl sm:text-[26px] font-medium text-[var(--color-foreground)] leading-tight">
                  {windowData.avgTurns !== null ? windowData.avgTurns.toFixed(1) : '-'}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--color-background)]/60 p-2.5 sm:rounded-none sm:bg-transparent sm:p-0 sm:px-4">
                <p className="text-xs text-[var(--color-disabled)]">Fluency</p>
                <p className="mt-1 sm:mt-1.5 font-mono-tabular text-2xl sm:text-[26px] font-medium text-[var(--color-foreground)] leading-tight">
                  {windowData.avgFluencyPct !== null ? `${windowData.avgFluencyPct}%` : '-'}
                </p>
              </div>
              <div className="col-span-2 sm:col-span-1 rounded-xl bg-[var(--color-background)]/60 p-2.5 sm:rounded-none sm:bg-transparent sm:p-0 sm:pl-4">
                <p className="text-xs text-[var(--color-disabled)]">Date</p>
                <p className="mt-1 sm:mt-1.5 font-mono-tabular text-lg sm:text-xl font-medium text-[var(--color-foreground)] leading-snug">
                  {formatRelativeDateVi(windowData.latestTimestamp)}
                </p>
              </div>
            </div>

            {/* Interactive Dual-Tone CFOP Phase Breakdown Bar + Floating Tooltip */}
            {cfop && (
              <CfopPhaseBar cfop={cfop} tooltipPlacement="bottom" isSingleSolve={false} />
            )}

            {/* Interactive Smooth Orange Spline Area Chart */}
            <div className="relative pt-2">
              {chartGeometry.points.length >= 2 ? (
                <div
                  className="relative select-none"
                  onMouseLeave={() => setHoveredChartIdx(null)}
                >
                  {activePoint && (
                    <div
                      data-testid="avg-chart-tooltip"
                      style={{
                        left: `${Math.min(82, Math.max(18, (activePoint.x / 520) * 100))}%`,
                      }}
                      className="pointer-events-none absolute -top-2 -translate-x-1/2 z-10 rounded-xl border border-[var(--color-border-strong)] bg-[#14171A]/95 px-3 py-2 shadow-xl whitespace-nowrap"
                    >
                      <p className="font-mono-tabular text-sm font-semibold text-[var(--color-foreground)]">
                        {activePoint.label}
                      </p>
                      <p className="mt-0.5 font-mono-tabular text-xs text-[var(--color-muted-foreground)]">
                        <span className="text-[var(--color-accent)]">single</span>
                        {' · #'}
                        {activePoint.idx + 1}
                        {' · '}
                        {formatRelativeDateVi(activePoint.timestamp)}
                      </p>
                    </div>
                  )}

                  <svg
                    viewBox="0 0 520 180"
                    className="w-full h-[160px] sm:h-[180px] overflow-visible touch-none"
                    role="img"
                    aria-label={`Biểu đồ chi tiết ${windowData.label}`}
                    onPointerMove={(e) => updateChartHoverFromClientX(e.currentTarget, e.clientX)}
                    onPointerDown={(e) => updateChartHoverFromClientX(e.currentTarget, e.clientX)}
                    onClick={() => {
                      if (activePoint && window.innerWidth >= 640) onSelectSolve(activePoint.solveId);
                    }}
                  >
                    <defs>
                      <linearGradient id="avgModalOrangeFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.26" />
                        <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <path d={chartGeometry.areaPath} fill="url(#avgModalOrangeFill)" />
                    <path
                      d={chartGeometry.linePath}
                      fill="none"
                      stroke="var(--color-accent)"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {activePoint && (
                      <>
                        <line
                          x1={activePoint.x}
                          y1={8}
                          x2={activePoint.x}
                          y2={180}
                          stroke="var(--color-border-strong)"
                          strokeWidth="1"
                        />
                        <circle
                          cx={activePoint.x}
                          cy={activePoint.y}
                          r={4.5}
                          fill="var(--color-accent)"
                          stroke="#131619"
                          strokeWidth="2"
                        />
                      </>
                    )}
                  </svg>
                </div>
              ) : (
                <p className="py-10 text-center text-sm text-[var(--color-muted-foreground)]">
                  Không đủ lượt hợp lệ để vẽ biểu đồ.
                </p>
              )}

              {/* Bottom-Right Share / Copy Action */}
              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={handleShare}
                  className="min-h-11 px-5 rounded-full border border-[var(--color-blue-edge)] bg-[var(--color-blue-soft)] hover:bg-[var(--color-blue-soft-hover)] text-sm font-medium text-[var(--color-ble)] inline-flex items-center gap-2 cursor-pointer transition-colors"
                >
                  {copied ? <Check className="h-4 w-4" /> : <Share2 className="h-4 w-4" />}
                  <span>{copied ? 'Đã copy thống kê' : 'Chia sẻ'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
