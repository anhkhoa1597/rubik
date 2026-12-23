import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { computeCfopInsights, type MajorCfopStage } from '../../modules/cfop-analyzer';
import {
  listRecordedSolves,
  type SolveDetailRecord,
  type SolveRecord,
} from '../../modules/storage-backup';
import { useAppStore } from '../../stores/useAppStore';

interface InsightsViewProps {
  onBack: () => void;
}

const STAGE_COLORS: Record<MajorCfopStage, string> = {
  Cross: '#825FB0',
  F2L: '#5450A0',
  OLL: '#3A82C2',
  PLL: '#42A88E',
};

export function InsightsView({ onBack }: InsightsViewProps) {
  const db = useAppStore((s) => s.db);
  const sessions = useAppStore((s) => s.sessions);

  const [solves, setSolves] = useState<SolveRecord[]>([]);
  const [detailsMap, setDetailsMap] = useState<Map<string, SolveDetailRecord>>(new Map());
  const [sessionFilter, setSessionFilter] = useState<string>('ALL');
  const [tpsMode, setTpsMode] = useState<'segregated' | 'linear'>('segregated');

  useEffect(() => {
    void Promise.all([listRecordedSolves(db), db.solveDetails.toArray()]).then(([sList, dList]) => {
      setSolves(sList);
      setDetailsMap(new Map(dList.map((d) => [d.solveId, d])));
    });
  }, [db]);

  const recordedSessions = useMemo(
    () => sessions.filter((s) => !s.incognito),
    [sessions],
  );

  const filteredSolves = useMemo(
    () =>
      sessionFilter === 'ALL'
        ? solves
        : solves.filter((s) => s.sessionId === sessionFilter),
    [solves, sessionFilter],
  );

  const report = useMemo(
    () => computeCfopInsights(filteredSolves, detailsMap),
    [filteredSolves, detailsMap],
  );

  const tpsSvg = useMemo(() => {
    const tpsCurve = report
      ? tpsMode === 'segregated'
        ? report.tpsCurveSegregated
        : report.tpsCurveLinear
      : [];
    if (!report || tpsCurve.length < 2) return null;
    const W = 360;
    const H = 185;
    const padL = 32;
    const padR = 12;
    const padT = 22;
    const padB = 26;
    const maxTps = Math.max(8, Math.ceil(Math.max(...tpsCurve.map((p) => p.tps)) / 2) * 2);

    const coords = tpsCurve.map((pt) => {
      const x = padL + (pt.progressPct / 100) * (W - padL - padR);
      const y = padT + (1 - pt.tps / maxTps) * (H - padT - padB);
      return { x, y };
    });

    const linePath = coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(' ');
    const baseY = H - padB;
    const areaPath = `${linePath} L${coords[coords.length - 1]!.x.toFixed(1)},${baseY} L${coords[0]!.x.toFixed(1)},${baseY} Z`;

    const yTicks = Array.from({ length: 5 }, (_, i) => {
      const val = maxTps - (i / 4) * maxTps;
      const y = padT + (i / 4) * (H - padT - padB);
      return { val, y };
    });

    const xOfPct = (pct: number) => padL + (pct / 100) * (W - padL - padR);
    const bounds =
      tpsMode === 'segregated'
        ? { f2l: 13, oll: 63, pll: 79 }
        : {
            f2l: report.tpsBoundariesPct.f2lStart,
            oll: report.tpsBoundariesPct.ollStart,
            pll: report.tpsBoundariesPct.pllStart,
          };

    return { W, H, padL, padR, padT, baseY, linePath, areaPath, yTicks, xOfPct, bounds };
  }, [report, tpsMode]);

  return (
    <div className="w-full max-w-6xl mx-auto px-3 sm:px-8 py-4 flex flex-col gap-4">
      {/* Top Bar */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="min-h-11 px-2 -ml-2 inline-flex items-center gap-1 text-sm font-medium text-[var(--color-accent)] cursor-pointer rounded-lg hover:bg-[var(--color-surface)]"
        >
          <ChevronLeft className="h-5 w-5" />
          <span>Data</span>
        </button>
        <h1 className="text-base font-semibold">Phân tích CFOP (Insights)</h1>
        <span className="w-14" />
      </div>

      {!report ? (
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-8 text-center space-y-2">
          <p className="text-sm font-semibold">Chưa đủ dữ liệu phân tích CFOP</p>
          <p className="text-xs text-[var(--color-muted-foreground)] max-w-md mx-auto">
            Hoàn thành ít nhất 1 lượt giải với GAN i4 (hoặc thử chế độ Mock ở Playground) để xem biểu đồ chia pha Cross / F2L / OLL / PLL và đường cong TPS.
          </p>
        </div>
      ) : (
        <>
          {/* Average CFOP Split Card (Img 13) */}
          <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Average CFOP Split</h2>
              <select
                aria-label="Lọc Insights theo session"
                value={sessionFilter}
                onChange={(e) => setSessionFilter(e.target.value)}
                className="min-h-11 rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-background)] px-3 text-xs"
              >
                <option value="ALL">Tất cả sessions ({solves.length})</option>
                {recordedSessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} [{solves.filter((x) => x.sessionId === s.id).length}]
                  </option>
                ))}
              </select>
            </div>

            {/* Your Splits Bar */}
            <div className="space-y-1.5">
              <p className="text-xs text-[var(--color-muted-foreground)]">Your Splits</p>
              <div className="flex items-center gap-2.5">
                <div className="flex-1 h-12 rounded-2xl overflow-hidden flex gap-0.5 bg-[var(--color-background)]">
                  {report.stages.map((st) => (
                    <div
                      key={st.stage}
                      style={{
                        width: `${Math.max(15, st.pct)}%`,
                        minWidth: '46px',
                        backgroundColor: STAGE_COLORS[st.stage],
                      }}
                      className="h-full px-1 flex flex-col items-center justify-center text-[#131619] font-mono-tabular leading-tight overflow-hidden"
                    >
                      <span className="text-[10px] font-bold truncate">
                        {(st.avgMs / 1000).toFixed(2)}s
                      </span>
                      <span className="text-[9px] opacity-85 truncate">{st.pct.toFixed(1)}%</span>
                    </div>
                  ))}
                </div>
                <span className="font-mono-tabular text-xs font-semibold shrink-0 min-w-12 text-right">
                  {(report.avgTotalMs / 1000).toFixed(2)}s
                </span>
              </div>
            </div>

            {/* Goal Splits Bar */}
            <div className="space-y-1.5">
              <p className="text-xs text-[var(--color-muted-foreground)]">Goal Splits</p>
              <div className="flex items-center gap-2.5">
                <div className="flex-1 h-12 rounded-2xl overflow-hidden flex gap-0.5 bg-[var(--color-background)] opacity-60">
                  {report.stages.map((st) => (
                    <div
                      key={st.stage}
                      style={{
                        width: `${Math.max(15, st.goalPct)}%`,
                        minWidth: '46px',
                        backgroundColor: STAGE_COLORS[st.stage],
                      }}
                      className="h-full px-1 flex flex-col items-center justify-center text-white font-mono-tabular leading-tight overflow-hidden"
                    >
                      <span className="text-[10px] font-semibold truncate">
                        {(st.goalMs / 1000).toFixed(2)}s
                      </span>
                      <span className="text-[9px] opacity-90 truncate">
                        {st.goalPct.toFixed(1)}%
                      </span>
                    </div>
                  ))}
                </div>
                <span className="font-mono-tabular text-xs text-[var(--color-muted-foreground)] shrink-0 min-w-12 text-right">
                  {(report.goalTotalMs / 1000).toFixed(2)}s
                </span>
              </div>
            </div>

            {/* 2x2 Phase Breakdown Cards */}
            <div className="grid grid-cols-2 gap-2.5">
              {report.stages.map((st) => {
                const slower = st.deltaMs > 0;
                const deltaCls = slower
                  ? 'text-[var(--color-destructive)]'
                  : 'text-[var(--color-optimal)]';
                return (
                  <div
                    key={st.stage}
                    className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] p-3 space-y-1"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: STAGE_COLORS[st.stage] }}
                      />
                      <span>{st.stage}</span>
                    </div>
                    <p className="font-mono-tabular text-sm font-semibold">
                      {(st.avgMs / 1000).toFixed(2)}s{' '}
                      <span className={`text-xs font-medium ${deltaCls}`}>
                        ({slower ? '+' : ''}
                        {(st.deltaMs / 1000).toFixed(2)}s)
                      </span>
                    </p>
                    <p className="font-mono-tabular text-xs text-[var(--color-muted-foreground)]">
                      {st.pct.toFixed(1)}%{' '}
                      <span className={deltaCls}>
                        ({st.deltaPct > 0 ? '+' : ''}
                        {st.deltaPct.toFixed(1)}%)
                      </span>
                    </p>
                    <p className="font-mono-tabular text-[11px] text-[var(--color-muted-foreground)]">
                      {st.avgTps.toFixed(2)} TPS · {st.avgTurns} turns
                    </p>
                  </div>
                );
              })}
            </div>

            {/* Coaching Tip Banner */}
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-[var(--color-muted-foreground)]">Tip</p>
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                  report.tip.tone === 'optimal'
                    ? 'border-[var(--color-optimal)]/35 bg-[#15241C] text-[var(--color-optimal-text)]'
                    : 'border-[var(--color-accent)]/40 bg-[var(--color-accent)]/12 text-[var(--color-accent)]'
                }`}
              >
                {report.tip.message}
              </div>
            </div>
          </section>

          {/* TPS Chart Card (Segregated | Linear — Img 14 & 15) */}
          <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">TPS Chart</h2>
              <div className="grid grid-cols-2 rounded-xl bg-[var(--color-background)] p-1 border border-[var(--color-border)]">
                <button
                  type="button"
                  onClick={() => setTpsMode('segregated')}
                  className={`min-h-11 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    tpsMode === 'segregated'
                      ? 'bg-[var(--color-blue)] text-white'
                      : 'text-[var(--color-muted-foreground)]'
                  }`}
                >
                  Segregated
                </button>
                <button
                  type="button"
                  onClick={() => setTpsMode('linear')}
                  className={`min-h-11 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    tpsMode === 'linear'
                      ? 'bg-[var(--color-blue)] text-white'
                      : 'text-[var(--color-muted-foreground)]'
                  }`}
                >
                  Linear
                </button>
              </div>
            </div>

            {tpsSvg && (
              <svg
                viewBox={`0 0 ${tpsSvg.W} ${tpsSvg.H}`}
                className="w-full h-48 sm:h-56"
                role="img"
                aria-label="Biểu đồ TPS theo tiến trình giải CFOP"
              >
                {tpsSvg.yTicks.map((t, i) => (
                  <g key={i}>
                    <line
                      x1={tpsSvg.padL}
                      x2={tpsSvg.W - tpsSvg.padR}
                      y1={t.y}
                      y2={t.y}
                      stroke="rgba(148,163,184,0.14)"
                      strokeWidth="1"
                    />
                    <text
                      x={tpsSvg.padL - 5}
                      y={t.y + 3}
                      textAnchor="end"
                      fill="#696C6F"
                      fontSize="9"
                      fontFamily="var(--font-mono)"
                    >
                      {Math.round(t.val)}
                    </text>
                  </g>
                ))}

                {/* Phase boundary dashed markers */}
                {(
                  [
                    ['F2L', tpsSvg.bounds.f2l, '#5450A0'],
                    ['OLL', tpsSvg.bounds.oll, '#3A82C2'],
                    ['PLL', tpsSvg.bounds.pll, '#42A88E'],
                  ] as const
                ).map(([label, pct, color]) => {
                  const x = tpsSvg.xOfPct(pct);
                  return (
                    <g key={label}>
                      <line
                        x1={x}
                        x2={x}
                        y1={tpsSvg.padT}
                        y2={tpsSvg.baseY}
                        stroke={color}
                        strokeDasharray="3 3"
                        strokeOpacity="0.85"
                        strokeWidth="1.2"
                      />
                      <text
                        x={x}
                        y={13}
                        textAnchor="middle"
                        fill={color}
                        fontSize="9"
                        fontWeight="600"
                        fontFamily="var(--font-mono)"
                      >
                        {label}
                      </text>
                    </g>
                  );
                })}

                <path d={tpsSvg.areaPath} fill="rgba(6,182,212,0.18)" />
                <path d={tpsSvg.linePath} fill="none" stroke="#78ADDE" strokeWidth="2" />

                {[0, 20, 40, 60, 80, 100].map((pct) => (
                  <text
                    key={pct}
                    x={tpsSvg.xOfPct(pct)}
                    y={tpsSvg.H - 6}
                    textAnchor="middle"
                    fill="#94A3B8"
                    fontSize="9"
                    fontFamily="var(--font-mono)"
                  >
                    {pct}%
                  </text>
                ))}
              </svg>
            )}

            <p className="text-center font-mono-tabular text-[11px] text-[var(--color-muted-foreground)]">
              Dựa trên {report.analyzedCount} lượt giải CFOP · Độ mượt TB {report.avgFluencyPct}%
            </p>
          </section>
        </>
      )}
    </div>
  );
}
