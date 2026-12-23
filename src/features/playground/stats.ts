import { type SolveDetailRecord, type SolveRecord } from '../../modules/storage-backup';

export type StatKey = 'single' | 'ao5' | 'ao12' | 'ao50' | 'ao100' | 'ao1000';
export type StatKind = 'now' | 'best';

export interface StatRow {
  key: StatKey;
  label: string;
  windowSize: number;
  now: number | null; // null = insufficient solves; Infinity = DNF
  best: number | null;
  nowStartIdx: number | null;
  bestStartIdx: number | null;
  isPbNow: boolean;
}

export interface AverageWindowSolveItem {
  /** 1-based chronological index inside the window (1..N, oldest -> newest). */
  index1Based: number;
  solve: SolveRecord;
  effectiveMs: number;
  /** WCA trimming classification: 'best' (green parens), 'worst' (red parens), or 'counted'. */
  trimRole: 'best' | 'worst' | 'counted';
}

export interface AverageWindowData {
  key: StatKey;
  label: string;
  kind: StatKind;
  windowSize: number;
  averageMs: number;
  isPb: boolean;
  solvesChronological: AverageWindowSolveItem[];
  avgTps: number | null;
  avgTurns: number | null;
  avgFluencyPct: number | null;
  latestTimestamp: number;
}

export interface AggregatePhaseSegment {
  id: 'Cross' | 'F2L-1' | 'F2L-2' | 'F2L-3' | 'F2L-4' | 'OLL' | 'PLL';
  label: string;
  group: 'Cross' | 'F2L' | 'OLL' | 'PLL';
  totalMs: number;
  recogMs: number;
  execMs: number;
  tps: number | null;
  turns: number | null;
  pct: number;
}

export interface AggregateCfopBreakdown {
  sampleCount: number;
  totalMs: number;
  cross: AggregatePhaseSegment;
  f2lSlots: readonly AggregatePhaseSegment[];
  f2lTotal: {
    totalMs: number;
    recogMs: number;
    execMs: number;
    tps: number | null;
    turns: number | null;
    pct: number;
  };
  oll: AggregatePhaseSegment;
  pll: AggregatePhaseSegment;
}

export function getEffectiveTimeMs(solve: Pick<SolveRecord, 'timeMs' | 'penalty'>): number {
  if (solve.penalty === 'dnf') return Number.POSITIVE_INFINITY;
  return solve.penalty === '+2' ? solve.timeMs + 2000 : solve.timeMs;
}

export function formatTimeMs(ms: number | null): string {
  if (ms === null) return '-';
  if (!Number.isFinite(ms)) return 'DNF';
  const clamped = Math.max(0, ms);
  const totalHundredths = Math.floor(clamped / 10);
  const hundredths = totalHundredths % 100;
  const totalSeconds = Math.floor(totalHundredths / 100);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60);

  const hh = String(hundredths).padStart(2, '0');
  if (minutes > 0) {
    const ss = String(seconds).padStart(2, '0');
    return `${minutes}:${ss}.${hh}`;
  }
  return `${seconds}.${hh}`;
}

export function computeWindowAverage(timesNewestFirst: readonly number[], windowSize: number): number | null {
  if (timesNewestFirst.length < windowSize) return null;
  const slice = timesNewestFirst.slice(0, windowSize);
  if (windowSize === 1) return slice[0]!;

  const trim = Math.ceil(windowSize * 0.05);
  const sorted = [...slice].sort((a, b) => a - b);
  const trimmed = sorted.slice(trim, windowSize - trim);
  if (trimmed.some((v) => !Number.isFinite(v))) {
    return Number.POSITIVE_INFINITY;
  }
  const sum = trimmed.reduce((acc, v) => acc + v, 0);
  return Math.round(sum / trimmed.length);
}

const STAT_WINDOWS: readonly { key: StatKey; label: string; size: number }[] = [
  { key: 'single', label: 'single', size: 1 },
  { key: 'ao5', label: 'ao5', size: 5 },
  { key: 'ao12', label: 'ao12', size: 12 },
  { key: 'ao50', label: 'ao50', size: 50 },
  { key: 'ao100', label: 'ao100', size: 100 },
  { key: 'ao1000', label: 'ao1000', size: 1000 },
];

/**
 * Computes WCA-accurate NOW and BEST statistics across `solves` (ordered newest-first),
 * along with the exact starting indices of both NOW and BEST windows.
 */
export function computeSessionStats(solvesNewestFirst: readonly SolveRecord[]): StatRow[] {
  const effectiveTimes = solvesNewestFirst.map(getEffectiveTimeMs);

  return STAT_WINDOWS.map(({ key, label, size }) => {
    if (effectiveTimes.length < size) {
      return {
        key,
        label,
        windowSize: size,
        now: null,
        best: null,
        nowStartIdx: null,
        bestStartIdx: null,
        isPbNow: false,
      };
    }

    const now = computeWindowAverage(effectiveTimes, size);
    let best: number | null = null;
    let bestStartIdx: number | null = null;

    for (let start = 0; start <= effectiveTimes.length - size; start++) {
      const val = computeWindowAverage(effectiveTimes.slice(start, start + size), size);
      if (val !== null && (best === null || val < best)) {
        best = val;
        bestStartIdx = start;
      }
    }

    const isPbNow =
      now !== null && best !== null && Number.isFinite(now) && now === best;

    return {
      key,
      label,
      windowSize: size,
      now,
      best,
      nowStartIdx: 0,
      bestStartIdx,
      isPbNow,
    };
  });
}

/**
 * Extracts the exact WCA solve window (oldest -> newest) for any clickable `ao5`..`ao1000`
 * (or `single`) stat cell, classifying trimmed fastest (green) and slowest (red) solves.
 */
export function extractAverageWindow(
  solvesNewestFirst: readonly SolveRecord[],
  key: StatKey,
  kind: StatKind,
): AverageWindowData | null {
  const rows = computeSessionStats(solvesNewestFirst);
  const row = rows.find((r) => r.key === key);
  if (!row) return null;

  const startIdx = kind === 'now' ? row.nowStartIdx : row.bestStartIdx;
  const avgValue = kind === 'now' ? row.now : row.best;
  if (startIdx === null || avgValue === null) return null;

  const windowSliceNewestFirst = solvesNewestFirst.slice(startIdx, startIdx + row.windowSize);
  if (windowSliceNewestFirst.length < row.windowSize) return null;

  const chronological = [...windowSliceNewestFirst].reverse();
  const effectiveTimes = chronological.map(getEffectiveTimeMs);

  const trimCount = row.windowSize > 1 ? Math.ceil(row.windowSize * 0.05) : 0;
  const bestIndices = new Set<number>();
  const worstIndices = new Set<number>();

  if (trimCount > 0) {
    const ranked = effectiveTimes
      .map((ms, idx) => ({ ms, idx }))
      .sort((a, b) => (a.ms !== b.ms ? a.ms - b.ms : a.idx - b.idx));
    for (let i = 0; i < trimCount; i++) {
      bestIndices.add(ranked[i]!.idx);
      worstIndices.add(ranked[ranked.length - 1 - i]!.idx);
    }
  }

  const solvesChronological: AverageWindowSolveItem[] = chronological.map((solve, idx) => ({
    index1Based: idx + 1,
    solve,
    effectiveMs: effectiveTimes[idx]!,
    trimRole: bestIndices.has(idx) ? 'best' : worstIndices.has(idx) ? 'worst' : 'counted',
  }));

  const tpsVals = chronological.map((s) => s.tps).filter((v): v is number => v !== null && Number.isFinite(v));
  const turnVals = chronological.map((s) => s.stm).filter((v): v is number => v !== null && Number.isFinite(v));
  const fluencyVals = chronological
    .map((s) => s.fluencyPct)
    .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));

  const avgTps =
    tpsVals.length > 0
      ? Number((tpsVals.reduce((a, b) => a + b, 0) / tpsVals.length).toFixed(2))
      : null;
  const avgTurns =
    turnVals.length > 0
      ? Number((turnVals.reduce((a, b) => a + b, 0) / turnVals.length).toFixed(1))
      : null;
  const avgFluencyPct =
    fluencyVals.length > 0
      ? Math.round(fluencyVals.reduce((a, b) => a + b, 0) / fluencyVals.length)
      : null;

  const latestTimestamp = chronological[chronological.length - 1]?.timestamp ?? Date.now();

  return {
    key,
    label: row.label,
    kind,
    windowSize: row.windowSize,
    averageMs: avgValue,
    isPb: kind === 'best' || row.isPbNow,
    solvesChronological,
    avgTps,
    avgTurns,
    avgFluencyPct,
    latestTimestamp,
  };
}

interface PhaseBucket {
  durationMs: number;
  recogMs: number;
  execMs: number;
  stm: number;
  count: number;
}

function emptyBucket(): PhaseBucket {
  return { durationMs: 0, recogMs: 0, execMs: 0, stm: 0, count: 0 };
}

/**
 * Aggregates average CFOP phase breakdowns (Cross, F2L Slots 1..4, OLL, PLL) with Recognition/Execution,
 * TPS, Turns, and Percentage across all smart solves in an average window.
 */
export function computeAggregateCfopBreakdown(
  solves: readonly SolveRecord[],
  detailsBySolveId: ReadonlyMap<string, SolveDetailRecord>,
): AggregateCfopBreakdown | null {
  const crossB = emptyBucket();
  const slotB: [PhaseBucket, PhaseBucket, PhaseBucket, PhaseBucket] = [
    emptyBucket(),
    emptyBucket(),
    emptyBucket(),
    emptyBucket(),
  ];
  const ollB = emptyBucket();
  const pllB = emptyBucket();

  let detailedSampleCount = 0;

  for (const solve of solves) {
    const detail = detailsBySolveId.get(solve.id);
    if (detail && detail.phases.length > 0) {
      detailedSampleCount += 1;
      for (const p of detail.phases) {
        let target: PhaseBucket | null = null;
        if (p.phase === 'Cross') target = crossB;
        else if (p.phase === 'F2L-1') target = slotB[0];
        else if (p.phase === 'F2L-2') target = slotB[1];
        else if (p.phase === 'F2L-3') target = slotB[2];
        else if (p.phase === 'F2L-4') target = slotB[3];
        else if (p.phase === 'OLL') target = ollB;
        else if (p.phase === 'PLL') target = pllB;

        if (target) {
          target.durationMs += Math.max(0, p.durationMs);
          target.recogMs += Math.max(0, p.recognitionMs);
          target.execMs += Math.max(0, p.executionMs);
          target.stm += Math.max(0, p.stm);
          target.count += 1;
        }
      }
    } else if (
      solve.crossMs != null ||
      solve.f2lMs != null ||
      solve.ollMs != null ||
      solve.pllMs != null
    ) {
      // Fallback to SolveRecord summary fields if detailed phases aren't present
      detailedSampleCount += 1;
      const cMs = Math.max(0, solve.crossMs ?? 0);
      const fMs = Math.max(0, solve.f2lMs ?? 0);
      const oMs = Math.max(0, solve.ollMs ?? 0);
      const pMs = Math.max(0, solve.pllMs ?? 0);
      crossB.durationMs += cMs;
      crossB.execMs += cMs;
      crossB.count += 1;
      for (let i = 0; i < 4; i++) {
        slotB[i]!.durationMs += fMs / 4;
        slotB[i]!.execMs += fMs / 4;
        slotB[i]!.count += 1;
      }
      ollB.durationMs += oMs;
      ollB.execMs += oMs;
      ollB.count += 1;
      pllB.durationMs += pMs;
      pllB.execMs += pMs;
      pllB.count += 1;
    }
  }

  if (detailedSampleCount === 0) return null;

  const avgMs = (b: PhaseBucket) => b.durationMs / detailedSampleCount;
  const crossAvg = avgMs(crossB);
  const slotAvgs = slotB.map(avgMs);
  const f2lAvg = slotAvgs.reduce((a, b) => a + b, 0);
  const ollAvg = avgMs(ollB);
  const pllAvg = avgMs(pllB);
  const grandTotal = Math.max(1, crossAvg + f2lAvg + ollAvg + pllAvg);

  const toSegment = (
    id: AggregatePhaseSegment['id'],
    label: string,
    group: AggregatePhaseSegment['group'],
    b: PhaseBucket,
  ): AggregatePhaseSegment => {
    const totalMs = b.durationMs / detailedSampleCount;
    const recogMs = b.recogMs / detailedSampleCount;
    const execMs = Math.max(0, totalMs - recogMs);
    const hasTurns = b.stm > 0;
    const turns = hasTurns ? Number((b.stm / detailedSampleCount).toFixed(1)) : null;
    const tps =
      hasTurns && totalMs > 0
        ? Number(((b.stm / detailedSampleCount) / (totalMs / 1000)).toFixed(2))
        : null;
    return {
      id,
      label,
      group,
      totalMs,
      recogMs,
      execMs,
      tps,
      turns,
      pct: Number(((totalMs / grandTotal) * 100).toFixed(1)),
    };
  };

  const cross = toSegment('Cross', 'Cross', 'Cross', crossB);
  const f2lSlots: AggregatePhaseSegment[] = [
    toSegment('F2L-1', 'F2L (Slot 1)', 'F2L', slotB[0]),
    toSegment('F2L-2', 'F2L (Slot 2)', 'F2L', slotB[1]),
    toSegment('F2L-3', 'F2L (Slot 3)', 'F2L', slotB[2]),
    toSegment('F2L-4', 'F2L (Slot 4)', 'F2L', slotB[3]),
  ];
  const oll = toSegment('OLL', 'OLL', 'OLL', ollB);
  const pll = toSegment('PLL', 'PLL', 'PLL', pllB);

  const f2lRecog = slotB.reduce((a, b) => a + b.recogMs, 0) / detailedSampleCount;
  const f2lStmSum = slotB.reduce((a, b) => a + b.stm, 0);
  const f2lTurns = f2lStmSum > 0 ? Number((f2lStmSum / detailedSampleCount).toFixed(1)) : null;
  const f2lTps =
    f2lStmSum > 0 && f2lAvg > 0
      ? Number(((f2lStmSum / detailedSampleCount) / (f2lAvg / 1000)).toFixed(2))
      : null;

  return {
    sampleCount: detailedSampleCount,
    totalMs: grandTotal,
    cross,
    f2lSlots,
    f2lTotal: {
      totalMs: f2lAvg,
      recogMs: f2lRecog,
      execMs: Math.max(0, f2lAvg - f2lRecog),
      tps: f2lTps,
      turns: f2lTurns,
      pct: Number(((f2lAvg / grandTotal) * 100).toFixed(1)),
    },
    oll,
    pll,
  };
}

export function formatRelativeDateVi(timestampMs: number, nowMs = Date.now()): string {
  const diffMs = Math.max(0, nowMs - timestampMs);
  const diffMin = Math.floor(diffMs / 60_000);
  const diffHours = Math.floor(diffMs / 3_600_000);
  const diffDays = Math.floor(diffMs / 86_400_000);

  if (diffMin < 1) return 'Vừa xong';
  if (diffHours < 24) return 'Hôm nay';
  if (diffDays === 1) return 'Hôm qua';
  if (diffDays < 30) return `${diffDays} ngày trước`;
  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths < 12) return `${diffMonths} tháng trước`;
  return `${Math.floor(diffMonths / 12)} năm trước`;
}

export function formatAverageShareText(data: AverageWindowData, sessionName: string): string {
  const header = `${data.label} (${data.kind === 'best' ? 'BEST' : 'NOW'}): ${formatTimeMs(data.averageMs)} · Session: ${sessionName}`;
  const metrics = [
    data.avgTps !== null ? `${data.avgTps.toFixed(2)} TPS` : null,
    data.avgTurns !== null ? `${data.avgTurns.toFixed(1)} turns` : null,
    data.avgFluencyPct !== null ? `${data.avgFluencyPct}% fluency` : null,
  ]
    .filter(Boolean)
    .join(' | ');

  const lines = data.solvesChronological.map((item) => {
    const raw =
      item.solve.penalty === 'dnf'
        ? `DNF(${formatTimeMs(item.solve.timeMs)})`
        : `${formatTimeMs(item.effectiveMs)}${item.solve.penalty === '+2' ? '+' : ''}`;
    const display = item.trimRole !== 'counted' ? `(${raw})` : raw;
    return `${item.index1Based}. ${display}   ${item.solve.scramble}`;
  });

  return [header, metrics, '', ...lines].filter((l, i) => i !== 1 || l.length > 0).join('\n');
}
