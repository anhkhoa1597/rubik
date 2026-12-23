import { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useShallow } from 'zustand/react/shallow';
import { Plus2Badge } from '../../components/Plus2Badge';
import { ChevronDown, ChevronLeft, ChevronUp, Trash2 } from 'lucide-react';
import { listRecordedSolves, type SolveDetailRecord, type SolveRecord } from '../../modules/storage-backup';
import { useAppStore } from '../../stores/useAppStore';
import { SolveAnalysisDrawer } from '../playground/SolveAnalysisDrawer';
import { computeWindowAverage, formatTimeMs, getEffectiveTimeMs } from '../playground/stats';

type MetricMode = 'single' | 'ao5' | 'ao12' | 'ao100';

interface HistoryViewProps {
  onBack: () => void;
}

export function HistoryView({ onBack }: HistoryViewProps) {
  const {
    db,
    sessions,
    removeSolvesBulk,
    toggleSolvePenalty,
    removeSolve,
    setRoute,
    setScramble,
    starFlaggedCase,
    showToast,
  } = useAppStore(
    useShallow((s) => ({
      db: s.db,
      sessions: s.sessions,
      removeSolvesBulk: s.removeSolvesBulk,
      toggleSolvePenalty: s.toggleSolvePenalty,
      removeSolve: s.removeSolve,
      setRoute: s.setRoute,
      setScramble: s.setScramble,
      starFlaggedCase: s.starFlaggedCase,
      showToast: s.showToast,
    })),
  );

  const [allSolves, setAllSolves] = useState<SolveRecord[]>([]);
  const [metric, setMetric] = useState<MetricMode>('single');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sessionFilter, setSessionFilter] = useState<string>('ALL');
  const [deviceFilter, setDeviceFilter] = useState<string>('ALL');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [inspectSolve, setInspectSolve] = useState<SolveRecord | null>(null);
  const [inspectDetail, setInspectDetail] = useState<SolveDetailRecord | null>(null);
  const listParentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void listRecordedSolves(db).then(setAllSolves);
  }, [db]);

  const recordedSessions = useMemo(
    () => sessions.filter((s) => !s.incognito),
    [sessions],
  );

  const deviceOptions = useMemo(() => {
    const set = new Set<string>();
    for (const s of allSolves) {
      if (s.deviceName) set.add(s.deviceName);
      else if (s.isSmartCube) set.add('GAN i4');
      else set.add('Manual Timer');
    }
    return [...set];
  }, [allSolves]);

  const filteredSolves = useMemo(() => {
    return allSolves.filter((s) => {
      if (sessionFilter !== 'ALL' && s.sessionId !== sessionFilter) return false;
      const dev = s.deviceName ?? (s.isSmartCube ? 'GAN i4' : 'Manual Timer');
      if (deviceFilter !== 'ALL' && dev !== deviceFilter) return false;
      return true;
    });
  }, [allSolves, sessionFilter, deviceFilter]);

  const rowVirtualizer = useVirtualizer({
    count: filteredSolves.length,
    getScrollElement: () => listParentRef.current,
    estimateSize: () => 45,
    overscan: 10,
    initialRect: { width: 720, height: 420 },
  });

  // Chronological series (oldest -> newest) for area chart
  const chartPoints = useMemo(() => {
    const chrono = [...filteredSolves].reverse();
    const effs = chrono.map(getEffectiveTimeMs);
    const out: { idx: number; sec: number }[] = [];

    if (metric === 'single') {
      effs.forEach((v, i) => {
        if (Number.isFinite(v)) out.push({ idx: i + 1, sec: v / 1000 });
      });
    } else {
      const win = metric === 'ao5' ? 5 : metric === 'ao12' ? 12 : 100;
      for (let i = win - 1; i < effs.length; i++) {
        const ao = computeWindowAverage(effs.slice(i - win + 1, i + 1), win);
        if (ao !== null && Number.isFinite(ao)) {
          out.push({ idx: i + 1, sec: ao / 1000 });
        }
      }
    }
    return out;
  }, [filteredSolves, metric]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkDelete = async () => {
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    await removeSolvesBulk(ids);
    setSelectedIds(new Set());
    const fresh = await listRecordedSolves(db);
    setAllSolves(fresh);
    showToast(`Đã xóa ${ids.length} lượt giải`, 'info');
  };

  const handleOpenSolve = async (s: SolveRecord) => {
    setInspectSolve(s);
    const detail = (await db.solveDetails.get(s.id)) ?? null;
    setInspectDetail(detail);
  };

  const strokeColor = metric === 'ao100' ? '#F2CC44' : '#78ADDE';
  const fillColor = metric === 'ao100' ? 'rgba(234,179,8,0.18)' : 'rgba(6,182,212,0.18)';

  const chartSvg = useMemo(() => {
    if (chartPoints.length < 2) return null;
    const W = 360;
    const H = 190;
    const padL = 36;
    const padR = 10;
    const padT = 12;
    const padB = 26;
    const vals = chartPoints.map((p) => p.sec);
    const rawMin = Math.min(...vals);
    const rawMax = Math.max(...vals);
    const span = Math.max(0.4, rawMax - rawMin);
    const minY = Math.max(0, rawMin - span * 0.08);
    const maxY = rawMax + span * 0.08;
    const yRange = Math.max(0.1, maxY - minY);

    const coords = chartPoints.map((pt, i) => {
      const x = padL + (i / (chartPoints.length - 1)) * (W - padL - padR);
      const y = padT + (1 - (pt.sec - minY) / yRange) * (H - padT - padB);
      return { x, y, idx: pt.idx };
    });

    const linePath = coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(' ');
    const baseY = H - padB;
    const areaPath = `${linePath} L${coords[coords.length - 1]!.x.toFixed(1)},${baseY} L${coords[0]!.x.toFixed(1)},${baseY} Z`;

    const yTicks = Array.from({ length: 5 }, (_, i) => {
      const frac = i / 4;
      const val = maxY - frac * yRange;
      const y = padT + frac * (H - padT - padB);
      return { val, y };
    });

    const xTicks = [0, 0.33, 0.66, 1].map((frac) => {
      const c = coords[Math.min(coords.length - 1, Math.round(frac * (coords.length - 1)))]!;
      return { x: c.x, label: `#${c.idx}` };
    });

    return { W, H, padL, padR, linePath, areaPath, yTicks, xTicks };
  }, [chartPoints]);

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
        <h1 className="text-base font-semibold">Lịch sử giải (History)</h1>
        <button
          type="button"
          onClick={() => setFiltersOpen((v) => !v)}
          className="min-h-11 px-3 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] font-mono-tabular text-xs inline-flex items-center gap-1.5 cursor-pointer"
        >
          <span>FILTERS</span>
          {filtersOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Collapsible Filters */}
      {filtersOpen && (
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label htmlFor="hist-session" className="block font-mono-tabular text-[11px] uppercase text-[var(--color-muted-foreground)]">
              SESSION
            </label>
            <select
              id="hist-session"
              value={sessionFilter}
              onChange={(e) => setSessionFilter(e.target.value)}
              className="w-full min-h-11 rounded-full border border-[var(--color-border-strong)] bg-[var(--color-background)] px-3.5 text-xs"
            >
              <option value="ALL">Tất cả sessions</option>
              {recordedSessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="hist-device" className="block font-mono-tabular text-[11px] uppercase text-[var(--color-muted-foreground)]">
              THIẾT BỊ
            </label>
            <select
              id="hist-device"
              value={deviceFilter}
              onChange={(e) => setDeviceFilter(e.target.value)}
              className="w-full min-h-11 rounded-full border border-[var(--color-border-strong)] bg-[var(--color-background)] px-3.5 text-xs"
            >
              <option value="ALL">Tất cả thiết bị</option>
              {deviceOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Segmented Metric Bar: Single | AO5 | AO12 | AO100 */}
      <div className="grid grid-cols-4 rounded-xl bg-[var(--color-surface)] p-1 border border-[var(--color-border)]">
        {(
          [
            ['single', 'Single'],
            ['ao5', 'AO5'],
            ['ao12', 'AO12'],
            ['ao100', 'AO100'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setMetric(id)}
            className={`min-h-11 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              metric === id
                ? 'bg-[var(--color-blue)] text-white'
                : 'text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Area Chart */}
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
        {chartSvg ? (
          <svg
            viewBox={`0 0 ${chartSvg.W} ${chartSvg.H}`}
            className="w-full h-48 sm:h-56"
            role="img"
            aria-label={`Biểu đồ lịch sử ${metric}`}
          >
            {chartSvg.yTicks.map((t, i) => (
              <g key={i}>
                <line
                  x1={chartSvg.padL}
                  x2={chartSvg.W - chartSvg.padR}
                  y1={t.y}
                  y2={t.y}
                  stroke="rgba(255,255,255,0.06)"
                  strokeWidth="1"
                />
                <text
                  x={chartSvg.padL - 5}
                  y={t.y + 3}
                  textAnchor="end"
                  fill="#696C6F"
                  fontSize="9"
                  fontFamily="var(--font-mono)"
                >
                  {t.val.toFixed(1)}
                </text>
              </g>
            ))}

            <path d={chartSvg.areaPath} fill={fillColor} />
            <path d={chartSvg.linePath} fill="none" stroke={strokeColor} strokeWidth="2" />

            {chartSvg.xTicks.map((t, i) => (
              <text
                key={i}
                x={t.x}
                y={chartSvg.H - 6}
                textAnchor="middle"
                fill="#696C6F"
                fontSize="9"
                fontFamily="var(--font-mono)"
              >
                {t.label}
              </text>
            ))}
          </svg>
        ) : (
          <p className="py-12 text-center text-xs text-[var(--color-muted-foreground)]">
            Cần ít nhất {metric === 'single' ? 2 : metric === 'ao5' ? 6 : metric === 'ao12' ? 13 : 101} lượt giải để vẽ biểu đồ {metric.toUpperCase()}.
          </p>
        )}
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div className="rounded-xl border border-[var(--color-destructive)]/40 bg-[var(--color-destructive)]/12 px-3.5 py-2 flex items-center justify-between gap-2 text-xs">
          <span>Đã chọn {selectedIds.size} lượt giải</span>
          <button
            type="button"
            onClick={() => void handleBulkDelete()}
            className="min-h-11 px-3 rounded-lg bg-[var(--color-destructive)] text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Xóa đã chọn</span>
          </button>
        </div>
      )}

      {/* Selectable Solve History Table (Virtualized — no 120-row cap) */}
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden">
        <div className="grid grid-cols-[44px_48px_1fr_64px_56px] items-center px-3 py-2.5 border-b border-[var(--color-border)] font-mono-tabular text-[11px] uppercase tracking-wider text-[var(--color-muted-foreground)]">
          <span />
          <span>#</span>
          <span>Time ({filteredSolves.length})</span>
          <span className="text-right">TPS</span>
          <span className="text-right">Turns</span>
        </div>

        <div
          ref={listParentRef}
          data-testid="history-virtual-list"
          data-total-solves={filteredSolves.length}
          className="max-h-[48dvh] overflow-y-auto"
        >
          {filteredSolves.length === 0 ? (
            <p className="py-10 text-center text-xs text-[var(--color-muted-foreground)]">
              Chưa có lượt giải nào khớp bộ lọc.
            </p>
          ) : (
            <div
              className="relative w-full"
              style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
            >
              {rowVirtualizer.getVirtualItems().map((vRow) => {
                const idx = vRow.index;
                const s = filteredSolves[idx];
                if (!s) return null;
                const checked = selectedIds.has(s.id);
                const eff = getEffectiveTimeMs(s);
                return (
                  <div
                    key={s.id}
                    data-index={idx}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${vRow.size}px`,
                      transform: `translateY(${vRow.start}px)`,
                    }}
                    className="grid grid-cols-[44px_48px_1fr_64px_56px] items-center px-3 border-b border-[var(--color-border)]/50 font-mono-tabular text-xs hover:bg-[var(--color-surface-elevated)]/60"
                  >
                    <label className="min-h-11 min-w-11 inline-flex items-center justify-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(s.id)}
                        aria-label={`Chọn lượt giải #${filteredSolves.length - idx}`}
                        className="h-4 w-4 accent-[#2A80CB]"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleOpenSolve(s)}
                      className="col-span-4 min-h-11 grid grid-cols-[48px_1fr_64px_56px] items-center text-left cursor-pointer"
                    >
                      <span className="text-[var(--color-muted-foreground)]">
                        {filteredSolves.length - idx}
                      </span>
                      <span className="font-semibold inline-flex items-center gap-1.5">
                        <span>
                          {s.penalty === 'dnf'
                            ? `DNF (${formatTimeMs(s.timeMs)})`
                            : formatTimeMs(eff)}
                        </span>
                        {s.penalty === '+2' && <Plus2Badge size="xs" />}
                      </span>
                      <span className="text-right text-[var(--color-muted-foreground)]">
                        {s.tps !== null ? s.tps.toFixed(2) : '-'}
                      </span>
                      <span className="text-right text-[var(--color-muted-foreground)]">
                        {s.stm !== null ? s.stm : '-'}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <SolveAnalysisDrawer
        solve={inspectSolve}
        solveNumber={
          inspectSolve
            ? filteredSolves.length - filteredSolves.findIndex((s) => s.id === inspectSolve.id)
            : undefined
        }
        sessionName={
          sessions.find((s) => s.id === inspectSolve?.sessionId)?.name ?? 'Default Session'
        }
        detail={inspectDetail}
        onClose={() => {
          setInspectSolve(null);
          setInspectDetail(null);
        }}
        onTogglePlus2={() => {
          if (!inspectSolve) return;
          const next = inspectSolve.penalty === '+2' ? 'none' : '+2';
          void toggleSolvePenalty(inspectSolve.id, next).then(async () => {
            setInspectSolve({ ...inspectSolve, penalty: next });
            setAllSolves(await listRecordedSolves(db));
          });
        }}
        onToggleDnf={() => {
          if (!inspectSolve) return;
          const next = inspectSolve.penalty === 'dnf' ? 'none' : 'dnf';
          void toggleSolvePenalty(inspectSolve.id, next).then(async () => {
            setInspectSolve({ ...inspectSolve, penalty: next });
            setAllSolves(await listRecordedSolves(db));
          });
        }}
        onDelete={() => {
          if (!inspectSolve) return;
          const delId = inspectSolve.id;
          void removeSolve(delId).then(async () => {
            setInspectSolve(null);
            setInspectDetail(null);
            setAllSolves(await listRecordedSolves(db));
          });
        }}
        onUseScramble={(sc) => {
          setRoute('playground');
          setScramble(sc);
          showToast('Đã nạp lại scramble vào Playground', 'info');
        }}
        onStarFinding={(f) => void starFlaggedCase(f)}
        onCopyScramble={(sc) => {
          void navigator.clipboard?.writeText(sc);
          showToast('Đã copy scramble', 'info');
        }}
      />
    </div>
  );
}
