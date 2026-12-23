import { type SolveDetailRecord, type SolveRecord } from '../storage-backup';

export type MajorCfopStage = 'Cross' | 'F2L' | 'OLL' | 'PLL';

export interface StageSplitSummary {
  stage: MajorCfopStage;
  avgMs: number;
  pct: number;
  goalMs: number;
  goalPct: number;
  deltaMs: number;
  deltaPct: number;
  avgTps: number;
  avgTurns: number;
}

export interface TpsCurvePoint {
  progressPct: number;
  tps: number;
}

export interface CfopInsightsReport {
  analyzedCount: number;
  avgTotalMs: number;
  goalTotalMs: number;
  avgFluencyPct: number;
  stages: StageSplitSummary[];
  /** Individual F2L slot split ratios (4 slots) for multi-segment Your Splits bar */
  f2lSlotPcts: [number, number, number, number];
  tip: {
    tone: 'optimal' | 'focus';
    message: string;
  };
  tpsBoundariesPct: {
    f2lStart: number;
    ollStart: number;
    pllStart: number;
  };
  tpsCurveSegregated: TpsCurvePoint[];
  tpsCurveLinear: TpsCurvePoint[];
}

const GOAL_RATIOS: Record<MajorCfopStage, number> = {
  Cross: 0.128,
  F2L: 0.5,
  OLL: 0.156,
  PLL: 0.216,
};

const STAGE_ORDER: readonly MajorCfopStage[] = ['Cross', 'F2L', 'OLL', 'PLL'];

export function computeCfopInsights(
  solves: readonly SolveRecord[],
  detailsById: ReadonlyMap<string, SolveDetailRecord>,
): CfopInsightsReport | null {
  const validPairs: { solve: SolveRecord; detail: SolveDetailRecord }[] = [];
  for (const solve of solves) {
    if (solve.penalty === 'dnf') continue;
    const detail = detailsById.get(solve.id);
    if (!detail || detail.phases.length === 0) continue;
    validPairs.push({ solve, detail });
  }

  if (validPairs.length === 0) return null;

  const sums: Record<MajorCfopStage, { ms: number; stm: number; count: number }> = {
    Cross: { ms: 0, stm: 0, count: 0 },
    F2L: { ms: 0, stm: 0, count: 0 },
    OLL: { ms: 0, stm: 0, count: 0 },
    PLL: { ms: 0, stm: 0, count: 0 },
  };
  const slotSums = [0, 0, 0, 0];
  let fluencySum = 0;
  let fluencyCount = 0;

  // TPS buckets (50 bins across 0..100%)
  const BIN_COUNT = 50;
  const linearBins = Array.from({ length: BIN_COUNT }, () => ({ sum: 0, count: 0 }));
  const segBins = Array.from({ length: BIN_COUNT }, () => ({ sum: 0, count: 0 }));

  for (const { solve, detail } of validPairs) {
    if (typeof solve.fluencyPct === 'number') {
      fluencySum += solve.fluencyPct;
      fluencyCount++;
    }
    let crossMs = 0;
    let f2lMs = 0;
    let ollMs = 0;
    let pllMs = 0;
    let crossStm = 0;
    let f2lStm = 0;
    let ollStm = 0;
    let pllStm = 0;

    for (const p of detail.phases) {
      if (p.phase === 'Cross') {
        crossMs += p.durationMs;
        crossStm += p.stm;
      } else if (p.phase.startsWith('F2L')) {
        f2lMs += p.durationMs;
        f2lStm += p.stm;
        const slotIdx = Number(p.phase.slice(4)) - 1;
        if (slotIdx >= 0 && slotIdx < 4) {
          slotSums[slotIdx]! += p.durationMs;
        }
      } else if (p.phase === 'OLL') {
        ollMs += p.durationMs;
        ollStm += p.stm;
      } else {
        // PLL or 1-look ZBLL
        pllMs += p.durationMs;
        pllStm += p.stm;
      }
    }

    sums.Cross.ms += crossMs;
    sums.Cross.stm += crossStm;
    sums.Cross.count++;
    sums.F2L.ms += f2lMs;
    sums.F2L.stm += f2lStm;
    sums.F2L.count++;
    sums.OLL.ms += ollMs;
    sums.OLL.stm += ollStm;
    sums.OLL.count++;
    sums.PLL.ms += pllMs;
    sums.PLL.stm += pllStm;
    sums.PLL.count++;

    // Sample instantaneous TPS along move stream
    const moves = detail.moves;
    if (moves.length >= 2) {
      const startTs = moves[0]!.timestampMs;
      const totalSpan = Math.max(100, moves[moves.length - 1]!.timestampMs - startTs);
      for (let i = 1; i < moves.length; i++) {
        const dtMs = Math.max(60, moves[i]!.timestampMs - moves[i - 1]!.timestampMs);
        const instTps = Math.min(14, 1000 / dtMs);
        const prog = Math.min(0.999, Math.max(0, (moves[i]!.timestampMs - startTs) / totalSpan));
        const bIdx = Math.floor(prog * BIN_COUNT);
        linearBins[bIdx]!.sum += instTps;
        linearBins[bIdx]!.count++;
      }

      // Segregated TPS mapped onto canonical phase regions (Cross 0..13%, F2L 13..63%, OLL 63..79%, PLL 79..100%)
      const regions: { phaseFilter: (p: string) => boolean; start: number; span: number }[] = [
        { phaseFilter: (p) => p === 'Cross', start: 0, span: 0.13 },
        { phaseFilter: (p) => p.startsWith('F2L'), start: 0.13, span: 0.5 },
        { phaseFilter: (p) => p === 'OLL', start: 0.63, span: 0.16 },
        { phaseFilter: (p) => p === 'PLL' || p === 'ZBLL', start: 0.79, span: 0.21 },
      ];

      for (const reg of regions) {
        const matching = detail.phases.filter((p) => reg.phaseFilter(p.phase));
        if (matching.length === 0) continue;
        const firstMoveIdx = matching[0]!.startMoveIdx;
        const lastMoveIdx = matching[matching.length - 1]!.endMoveIdx;
        const moveSpan = Math.max(1, lastMoveIdx - firstMoveIdx);
        for (let mIdx = Math.max(1, firstMoveIdx); mIdx < Math.min(moves.length, lastMoveIdx); mIdx++) {
          const dtMs = Math.max(60, moves[mIdx]!.timestampMs - moves[mIdx - 1]!.timestampMs);
          const instTps = Math.min(14, 1000 / dtMs);
          const localFrac = (mIdx - firstMoveIdx) / moveSpan;
          const globalFrac = Math.min(0.999, reg.start + localFrac * reg.span);
          const bIdx = Math.floor(globalFrac * BIN_COUNT);
          segBins[bIdx]!.sum += instTps;
          segBins[bIdx]!.count++;
        }
      }
    }
  }

  const n = validPairs.length;
  const avgStageMs: Record<MajorCfopStage, number> = {
    Cross: sums.Cross.ms / n,
    F2L: sums.F2L.ms / n,
    OLL: sums.OLL.ms / n,
    PLL: sums.PLL.ms / n,
  };
  const avgTotalMs = Math.max(
    1,
    avgStageMs.Cross + avgStageMs.F2L + avgStageMs.OLL + avgStageMs.PLL,
  );
  // Goal total rounded cleanly to nearest 0.5s (at least 1s)
  const goalTotalMs = Math.max(1000, Math.round(avgTotalMs / 500) * 500);

  const stages: StageSplitSummary[] = STAGE_ORDER.map((stage) => {
    const avgMs = avgStageMs[stage];
    const pct = (avgMs / avgTotalMs) * 100;
    const goalPct = GOAL_RATIOS[stage] * 100;
    const goalMs = goalTotalMs * GOAL_RATIOS[stage];
    const avgTurns = sums[stage].stm / n;
    const avgTps = avgMs > 0 ? Number((avgTurns / (avgMs / 1000)).toFixed(2)) : 0;
    return {
      stage,
      avgMs,
      pct,
      goalMs,
      goalPct,
      deltaMs: avgMs - goalMs,
      deltaPct: pct - goalPct,
      avgTps,
      avgTurns: Number(avgTurns.toFixed(1)),
    };
  });

  const f2lTotalSlotMs = Math.max(1, slotSums.reduce((a, b) => a + b, 0));
  const f2lSlotPcts: [number, number, number, number] = [
    (slotSums[0]! / f2lTotalSlotMs) * 100 || 25,
    (slotSums[1]! / f2lTotalSlotMs) * 100 || 25,
    (slotSums[2]! / f2lTotalSlotMs) * 100 || 25,
    (slotSums[3]! / f2lTotalSlotMs) * 100 || 25,
  ];

  // Determine smart coaching Tip
  const worst = [...stages].sort((a, b) => b.deltaPct - a.deltaPct)[0]!;
  const tip =
    worst.deltaPct <= 3.5
      ? {
          tone: 'optimal' as const,
          message: 'Tỉ lệ các giai đoạn CFOP của bạn rất cân bằng!',
        }
      : {
          tone: 'focus' as const,
          message: `Tập trung tối ưu ${worst.stage}: đang chiếm +${worst.deltaPct.toFixed(1)}% (+${(worst.deltaMs / 1000).toFixed(2)}s) so với chuẩn mục tiêu.`,
        };

  const toCurve = (bins: { sum: number; count: number }[]): TpsCurvePoint[] => {
    let lastVal = 4.0;
    return bins.map((b, idx) => {
      const val = b.count > 0 ? Number((b.sum / b.count).toFixed(2)) : lastVal;
      lastVal = val;
      return {
        progressPct: Math.round(((idx + 0.5) / BIN_COUNT) * 100),
        tps: val,
      };
    });
  };

  const crossPct = stages[0]!.pct;
  const f2lPct = stages[1]!.pct;
  const ollPct = stages[2]!.pct;

  return {
    analyzedCount: n,
    avgTotalMs,
    goalTotalMs,
    avgFluencyPct: fluencyCount > 0 ? Math.round(fluencySum / fluencyCount) : 75,
    stages,
    f2lSlotPcts,
    tip,
    tpsBoundariesPct: {
      f2lStart: Math.round(crossPct),
      ollStart: Math.round(crossPct + f2lPct),
      pllStart: Math.round(crossPct + f2lPct + ollPct),
    },
    tpsCurveSegregated: toCurve(segBins),
    tpsCurveLinear: toCurve(linearBins),
  };
}
