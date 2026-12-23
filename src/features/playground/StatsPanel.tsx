import { useMemo, useState } from 'react';
import { Plus2Badge } from '../../components/Plus2Badge';
import { type SolveRecord } from '../../modules/storage-backup';
import {
  computeSessionStats,
  computeWindowAverage,
  formatTimeMs,
  getEffectiveTimeMs,
  type StatKey,
  type StatKind,
} from './stats';

interface StatsPanelProps {
  solves: readonly SolveRecord[];
  onSelectStat?: (key: StatKey, kind: StatKind) => void;
}

const CHART_METRICS: readonly { key: StatKey; size: number }[] = [
  { key: 'single', size: 1 },
  { key: 'ao5', size: 5 },
  { key: 'ao12', size: 12 },
];

export function StatsPanel({ solves, onSelectStat }: StatsPanelProps) {
  const [chartMetric, setChartMetric] = useState<StatKey>('single');
  const rows = useMemo(() => computeSessionStats(solves), [solves]);

  const series = useMemo(() => {
    const cfg = CHART_METRICS.find((m) => m.key === chartMetric) ?? CHART_METRICS[0]!;
    const timesNewestFirst = solves.map(getEffectiveTimeMs);
    const points: number[] = [];
    // Build chronological trend (oldest -> newest), capped at last 40 points
    const maxStart = timesNewestFirst.length - cfg.size;
    for (let start = maxStart; start >= 0; start--) {
      const avg = computeWindowAverage(timesNewestFirst.slice(start, start + cfg.size), cfg.size);
      if (avg !== null && Number.isFinite(avg)) {
        points.push(avg);
      }
    }
    return points.slice(-40);
  }, [solves, chartMetric]);

  const { polylinePoints, areaPoints } = useMemo(() => {
    if (series.length < 2) return { polylinePoints: '', areaPoints: '' };
    const min = Math.min(...series);
    const max = Math.max(...series);
    const range = Math.max(100, max - min);
    const width = 220;
    const height = 74;
    const coords = series.map((val, idx) => {
      const x = (idx / (series.length - 1)) * width;
      const y = height - ((val - min) / range) * (height - 14) - 7;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    return {
      polylinePoints: coords.join(' '),
      areaPoints: `0,${height} ${coords.join(' ')} ${width},${height}`,
    };
  }, [series]);

  return (
    <div className="flex flex-col gap-7">
      <div>
        <div className="grid grid-cols-[1fr_76px_76px] gap-x-3 pb-2 font-mono-tabular text-xs uppercase tracking-wider text-[var(--color-disabled)]">
          <span />
          <span className="text-right">NOW</span>
          <span className="text-right">BEST</span>
        </div>

        <div className="space-y-0.5">
          {rows.map((row) => {
            const nowHasPlus2 =
              row.key === 'single' &&
              row.nowStartIdx !== null &&
              solves[row.nowStartIdx]?.penalty === '+2';
            const bestHasPlus2 =
              row.key === 'single' &&
              row.bestStartIdx !== null &&
              solves[row.bestStartIdx]?.penalty === '+2';
            const nowDisplayMs =
              nowHasPlus2 && row.nowStartIdx !== null
                ? solves[row.nowStartIdx]!.timeMs
                : row.now;
            const bestDisplayMs =
              bestHasPlus2 && row.bestStartIdx !== null
                ? solves[row.bestStartIdx]!.timeMs
                : row.best;
            return (
            <div
              key={row.key}
              className="grid grid-cols-[1fr_76px_76px] items-center gap-x-3 py-1.5 font-mono-tabular text-sm"
            >
              <span className="flex items-center justify-end gap-1.5">
                {row.isPbNow && (
                  <span className="text-xs font-semibold text-[var(--color-accent)]">
                    PB
                  </span>
                )}
                <span className={row.isPbNow ? 'text-[var(--color-accent)] font-medium' : 'text-[var(--color-disabled)]'}>
                  {row.label}
                </span>
              </span>
              {row.now !== null && onSelectStat ? (
                <button
                  type="button"
                  onClick={() => onSelectStat(row.key, 'now')}
                  aria-label={`Xem thống kê ${row.label} hiện tại`}
                  className={`inline-flex items-center justify-end gap-1 rounded-md px-1.5 py-0.5 -mx-1.5 hover:bg-[var(--color-surface)] hover:text-[var(--color-accent)] cursor-pointer transition-colors ${
                    row.isPbNow ? 'text-[var(--color-accent)] font-medium' : 'text-[var(--color-foreground)]'
                  }`}
                >
                  <span>{formatTimeMs(nowDisplayMs)}</span>
                  {nowHasPlus2 && <Plus2Badge size="xs" />}
                </button>
              ) : (
                <span className={`inline-flex items-center justify-end gap-1 ${row.isPbNow ? 'text-[var(--color-accent)] font-medium' : row.now !== null ? 'text-[var(--color-foreground)]' : 'text-[var(--color-disabled)]'}`}>
                  <span>{formatTimeMs(nowDisplayMs)}</span>
                  {nowHasPlus2 && <Plus2Badge size="xs" />}
                </span>
              )}
              {row.best !== null && onSelectStat ? (
                <button
                  type="button"
                  onClick={() => onSelectStat(row.key, 'best')}
                  aria-label={`Xem thống kê ${row.label} tốt nhất`}
                  className={`inline-flex items-center justify-end gap-1 rounded-md px-1.5 py-0.5 -mx-1.5 hover:bg-[var(--color-surface)] hover:text-[var(--color-accent)] cursor-pointer transition-colors ${
                    row.isPbNow ? 'text-[var(--color-accent)] font-medium' : 'text-[var(--color-disabled)]'
                  }`}
                >
                  <span>{formatTimeMs(bestDisplayMs)}</span>
                  {bestHasPlus2 && <Plus2Badge size="xs" />}
                </button>
              ) : (
                <span className={`inline-flex items-center justify-end gap-1 ${row.isPbNow ? 'text-[var(--color-accent)] font-medium' : 'text-[var(--color-disabled)]'}`}>
                  <span>{formatTimeMs(bestDisplayMs)}</span>
                  {bestHasPlus2 && <Plus2Badge size="xs" />}
                </span>
              )}
            </div>
            );
          })}
        </div>
      </div>

      {/* Quiet Acubemy Trend Sparkline with metric pills tucked neatly underneath */}
      <div className="flex flex-col gap-2.5">
        {series.length >= 2 ? (
          <svg
            viewBox="0 0 220 74"
            className="w-full h-[74px] overflow-visible"
            role="img"
            aria-label={`Biểu đồ xu hướng ${chartMetric}`}
          >
            <defs>
              <linearGradient id="trendFillOrange" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.22" />
                <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0" />
              </linearGradient>
            </defs>
            <polygon fill="url(#trendFillOrange)" points={areaPoints} />
            <polyline
              fill="none"
              stroke="var(--color-accent)"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={polylinePoints}
            />
          </svg>
        ) : (
          <p className="py-5 text-center text-xs text-[var(--color-disabled)]">
            Chưa đủ dữ liệu biểu đồ.
          </p>
        )}

        <div className="flex justify-end gap-1" role="group" aria-label="Chọn chỉ số biểu đồ">
          {CHART_METRICS.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setChartMetric(m.key)}
              className={`px-2.5 py-1 rounded-full text-xs font-mono-tabular cursor-pointer transition-colors ${
                chartMetric === m.key
                  ? 'bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-foreground-secondary)] font-medium'
                  : 'text-[var(--color-disabled)] hover:text-[var(--color-foreground)]'
              }`}
            >
              {m.key}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
