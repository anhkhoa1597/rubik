import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Info,
  RotateCcw,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { Plus2Badge } from '../../components/Plus2Badge';
import {
  SOLVED_FACELETS,
  applyAlg,
  applyMove,
  collapsePhysicalMoves,
  formatAlg,
  formatAlgString,
  invertAlg,
  simplifyAlg,
  type DirectionId,
} from '../../modules/cube-engine';
import { loadAllSubsets, type CatalogCase } from '../../modules/alg-catalog';
import { buildTrainingDeck } from '../../modules/srs-training';
import type {
  HabitFindingRecord,
  SolveDetailRecord,
  SolveRecord,
} from '../../modules/storage-backup';
import { useAppStore } from '../../stores/useAppStore';
import { useTrainingStore } from '../training/useTrainingStore';
import { formatTimeMs, getEffectiveTimeMs } from './stats';
import {
  buildInferredReplayGyroFrames,
  sampleGyroQuaternionAtMs,
} from './replayGyro';
import {
  formatRelativeTime,
  type StepColumnEntry,
} from './solveAnalysisUtils';
import { SolveReplayCard } from './SolveReplayCard';
import { ReconstructionPanel } from './ReconstructionPanel';
import { StepAnalysisMatrix } from './StepAnalysisMatrix';

interface SolveAnalysisDrawerProps {
  solve: SolveRecord | null;
  solveNumber?: number;
  sessionName?: string;
  detail: SolveDetailRecord | null;
  onClose: () => void;
  onTogglePlus2: () => void;
  onToggleDnf: () => void;
  onDelete: () => void;
  onUseScramble: (scramble: string) => void;
  onStarFinding: (finding: HabitFindingRecord) => void;
  onCopyScramble: (scramble: string) => void;
}

const PLAYBACK_SPEEDS = [0.5, 1, 1.5, 2] as const;

export function SolveAnalysisDrawer({
  solve,
  solveNumber,
  sessionName = 'Default Session',
  detail,
  onClose,
  onTogglePlus2,
  onToggleDnf,
  onDelete,
  onUseScramble,
  onStarFinding,
  onCopyScramble,
}: SolveAnalysisDrawerProps) {
  const settings = useAppStore((s) => s.settings);
  const lookupIndex = useAppStore((s) => s.lookupIndex);
  const coreCases = useAppStore((s) => s.coreCases);
  const db = useAppStore((s) => s.db);
  const setRoute = useAppStore((s) => s.setRoute);
  const openAlgorithmCase = useAppStore((s) => s.openAlgorithmCase);
  const showToast = useAppStore((s) => s.showToast);
  const startDirectDeck = useTrainingStore((s) => s.startDirectDeck);

  const [tab, setTab] = useState<'reconstruction' | 'steps'>('reconstruction');
  const [playIdx, setPlayIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(1); // x1 default
  const [replayGyro, setReplayGyro] = useState(true);
  const [replayClockMs, setReplayClockMs] = useState(0);
  const [copiedScramble, setCopiedScramble] = useState(false);
  const copyFeedbackTimerRef = useRef<number | null>(null);
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  const speed = PLAYBACK_SPEEDS[speedIdx]!;
  const moves = useMemo(() => detail?.moves ?? [], [detail?.moves]);
  const detailPhases = useMemo(() => detail?.phases ?? [], [detail?.phases]);

  // Primary stored scramble, falling back to exact inverted solution for hand-scrambled / legacy solves
  const effectiveScramble = useMemo(() => {
    const stored = solve?.scramble?.trim() ?? '';
    if (stored) return stored;
    if (moves.length === 0) return '';
    try {
      return formatAlg(simplifyAlg(invertAlg(moves.map((m) => m.move).join(' '))));
    } catch {
      return '';
    }
  }, [solve?.scramble, moves]);
  const isReconstructedScramble = Boolean(!solve?.scramble?.trim() && effectiveScramble);

  // Precompute all 54-facelet states for instant scrubbing
  const replayStates = useMemo(() => {
    if (!solve) return [SOLVED_FACELETS];
    let curr = SOLVED_FACELETS;
    try {
      curr = effectiveScramble ? applyAlg(SOLVED_FACELETS, effectiveScramble) : SOLVED_FACELETS;
    } catch {
      curr = SOLVED_FACELETS;
    }
    const list = [curr];
    for (const m of moves) {
      try {
        curr = applyMove(curr, m.move);
      } catch {
        // ignore unknown token during replay
      }
      list.push(curr);
    }
    return list;
  }, [solve, effectiveScramble, moves]);

  const hasRecordedGyro = Boolean(detail?.gyroFrames && detail.gyroFrames.length > 0);
  const effectiveGyroFrames = useMemo(() => {
    if (detail?.gyroFrames && detail.gyroFrames.length > 0) {
      return detail.gyroFrames;
    }
    if (!solve || moves.length === 0) return [];
    return buildInferredReplayGyroFrames({
      states: replayStates,
      moves,
      phases: detailPhases,
      totalTimeMs: solve.timeMs,
    });
  }, [detail?.gyroFrames, solve, replayStates, moves, detailPhases]);

  const firstMoveTs = moves[0]?.timestampMs ?? 0;
  const discreteMoveRelMs = useMemo(() => {
    if (!solve || playIdx <= 0) return 0;
    if (playIdx >= moves.length) return solve.timeMs;
    return Math.max(0, (moves[playIdx - 1]?.timestampMs ?? firstMoveTs) - firstMoveTs);
  }, [solve, playIdx, moves, firstMoveTs]);

  // Reset playback state when opening a new solve; auto-expand first blunder/fumble/predicted highlight if any
  useEffect(() => {
    setPlayIdx(0);
    setPlaying(false);
    setReplayClockMs(0);
    setCopiedScramble(false);
    setTab('reconstruction');
    const initialExpanded: Record<string, boolean> = {};
    const firstInteresting = detail?.phases.find(
      (p) =>
        p.qualityTag === 'blunder' ||
        p.qualityTag === 'fumble' ||
        p.qualityTag === 'predicted',
    );
    if (firstInteresting) {
      const idx = detail!.phases.indexOf(firstInteresting);
      initialExpanded[`${firstInteresting.phase}-${idx}`] = true;
    }
    setExpandedKeys(initialExpanded);
  }, [solve?.id, detail]);

  useEffect(() => {
    return () => {
      if (copyFeedbackTimerRef.current !== null) {
        window.clearTimeout(copyFeedbackTimerRef.current);
      }
    };
  }, []);

  // Keep replayClockMs locked to discrete move timestamp when paused or manually scrubbed
  useEffect(() => {
    if (!playing) {
      setReplayClockMs(discreteMoveRelMs);
    }
  }, [playing, discreteMoveRelMs]);

  // Playback loop respecting actual inter-move timing scaled by speed + smooth sub-move gyro clock interpolation
  useEffect(() => {
    if (!playing || moves.length === 0) return;
    if (playIdx >= moves.length) {
      setPlaying(false);
      return;
    }
    const prevTs = playIdx > 0 ? moves[playIdx - 1]!.timestampMs : firstMoveTs;
    const curTs = moves[playIdx]!.timestampMs;
    const prevRelMs = playIdx > 0 ? Math.max(0, prevTs - firstMoveTs) : 0;
    const nextRelMs = Math.max(prevRelMs, curTs - firstMoveTs);
    const rawDelay = playIdx === 0 ? 180 : Math.min(1200, Math.max(70, curTs - prevTs));
    const scaledMs = Math.max(45, Math.round(rawDelay / speed));

    const segStartPerf = performance.now();
    let rafId: number | null = null;
    let lastClockUpdatePerf = segStartPerf;

    const tickGyroClock = (nowPerf: number) => {
      const elapsed = nowPerf - segStartPerf;
      const frac = Math.min(1, Math.max(0, elapsed / scaledMs));
      if (nowPerf - lastClockUpdatePerf >= 28) {
        lastClockUpdatePerf = nowPerf;
        setReplayClockMs(Math.round(prevRelMs + (nextRelMs - prevRelMs) * frac));
      }
      if (elapsed < scaledMs) {
        rafId = window.requestAnimationFrame(tickGyroClock);
      }
    };

    if (replayGyro && nextRelMs > prevRelMs && typeof window.requestAnimationFrame === 'function') {
      rafId = window.requestAnimationFrame(tickGyroClock);
    }

    const timer = window.setTimeout(() => {
      setReplayClockMs(playIdx + 1 >= moves.length ? (solve?.timeMs ?? nextRelMs) : nextRelMs);
      setPlayIdx((idx) => {
        const next = idx + 1;
        if (next >= moves.length) setPlaying(false);
        return Math.min(moves.length, next);
      });
    }, scaledMs);

    return () => {
      window.clearTimeout(timer);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [playing, playIdx, moves, firstMoveTs, speed, replayGyro, solve?.timeMs]);

  const activeReplayQuat = useMemo(
    () => (replayGyro ? sampleGyroQuaternionAtMs(effectiveGyroFrames, replayClockMs) : null),
    [replayGyro, effectiveGyroFrames, replayClockMs],
  );

  const handleOpenCaseInAlgorithms = useCallback(
    (caseId: string, direction?: DirectionId) => {
      onClose();
      openAlgorithmCase(caseId, direction);
    },
    [onClose, openAlgorithmCase],
  );

  const handlePracticePhaseCase = useCallback(
    async (caseId: string, direction: DirectionId, caseLabel: string) => {
      let baseCase: CatalogCase | undefined = coreCases.find((c) => c.id === caseId);
      if (!baseCase) {
        const all = await loadAllSubsets();
        baseCase = all.find((c) => c.id === caseId);
      }
      if (!baseCase) {
        const custom = await db.customCases.get(caseId);
        if (custom) {
          baseCase = {
            id: custom.id,
            subset: 'CUSTOM',
            group: custom.group,
            name: custom.name,
            mode: custom.mode,
            baseAlg: custom.baseAlg,
            variants: [{ moves: custom.baseAlg, usagePct: null, usageSource: 'custom' }],
            scrambles: custom.scrambles,
          };
        }
      }
      if (!baseCase) return;

      const [prefs, srsCards] = await Promise.all([
        db.algPreferences.toArray(),
        db.srsCards.toArray(),
      ]);
      const deck = buildTrainingDeck({
        cases: [baseCase],
        prefs,
        srsCards,
        filter: { source: 'subset', directions: [direction], limit: 1 },
      });
      if (deck.length > 0) {
        startDirectDeck(deck, 'learn');
      }
      onClose();
      setRoute('training');
      showToast(`Đã mở Training: ${caseLabel}`, 'optimal');
    },
    [coreCases, db, startDirectDeck, onClose, setRoute, showToast],
  );

  if (!solve) return null;

  const effTime = getEffectiveTimeMs(solve);
  const phases = detailPhases;
  const totalPhaseMs = phases.reduce((acc, p) => acc + Math.max(50, p.durationMs), 0);
  const currentReplayMs = playing ? Math.min(solve.timeMs, replayClockMs) : discreteMoveRelMs;

  const findingByPhase = new Map<string, HabitFindingRecord>();
  for (const f of detail?.habitFindings ?? []) {
    findingByPhase.set(f.phase, f);
  }

  // Active phase index synced to 3D Replay playIdx (used for Step Analysis column spotlight)
  const activePhaseIdx = (() => {
    if (phases.length === 0) return -1;
    if (playIdx >= moves.length) return phases.length - 1;
    const found = phases.findIndex((p) => playIdx >= p.startMoveIdx && playIdx < p.endMoveIdx);
    return found >= 0 ? found : 0;
  })();

  // Precompute cumulative step metrics + TOTAL summary for Step Analysis matrix
  let runningMs = 0;
  let totalRecogMs = 0;
  let totalExecMs = 0;
  let totalTurns = 0;
  const stepColumns: StepColumnEntry[] = phases.map((p, idx) => {
    const isCross = p.phase === 'Cross';
    const recogMs = isCross ? 0 : p.recognitionMs;
    const execMs = isCross ? p.durationMs : p.executionMs;
    runningMs += p.durationMs;
    totalRecogMs += recogMs;
    totalExecMs += execMs;
    totalTurns += p.stm;

    const resolved = p.directionalId ? lookupIndex?.getByDirectionalId(p.directionalId) : null;
    const shortCaseName = resolved
      ? resolved.name
      : p.caseId
        ? p.caseId.replace(/-/g, ' ')
        : null;

    return {
      key: `${p.phase}-${idx}`,
      idx,
      phase: p,
      isCross,
      recogMs,
      execMs,
      cumulativeMs: runningMs,
      shortCaseName,
    };
  });

  // Scrubber thumb percentage mathematically locked to each dual-tone phase bar
  const thumbPct = (() => {
    if (playIdx <= 0) return 0;
    if (playIdx >= moves.length) return 100;
    if (stepColumns.length === 0 || totalPhaseMs <= 0) {
      return (playIdx / Math.max(1, moves.length)) * 100;
    }
    const activeCol = stepColumns[activePhaseIdx];
    if (!activeCol) return (playIdx / Math.max(1, moves.length)) * 100;
    const phaseStartMs = activeCol.cumulativeMs - activeCol.phase.durationMs;
    const span = Math.max(1, activeCol.phase.endMoveIdx - activeCol.phase.startMoveIdx);
    const localIdx = Math.max(0, playIdx - activeCol.phase.startMoveIdx);
    if (localIdx === 0) {
      return Math.min(100, Math.max(0, (phaseStartMs / totalPhaseMs) * 100));
    }
    const pauseMs = activeCol.isCross ? 0 : activeCol.recogMs;
    const posMs = phaseStartMs + pauseMs + (localIdx / span) * activeCol.execMs;
    return Math.min(100, Math.max(0, (posMs / totalPhaseMs) * 100));
  })();

  const totalMatrixMs = Math.max(1, runningMs || solve.timeMs);
  const recogPct = Math.round((totalRecogMs / totalMatrixMs) * 100);
  const execPct = Math.max(0, 100 - recogPct);
  const overallTps =
    totalMatrixMs > 0 ? (totalTurns / (totalMatrixMs / 1000)).toFixed(2) : (solve.tps?.toFixed(2) ?? '-');

  const crossEntry = stepColumns.find((c) => c.phase.phase === 'Cross') ?? null;
  const f2lEntries = stepColumns.filter((c) => c.phase.phase.startsWith('F2L'));
  const f2lTotalMs = f2lEntries.reduce((acc, c) => acc + c.phase.durationMs, 0);
  const ollEntry = stepColumns.find((c) => c.phase.phase === 'OLL') ?? null;
  const pllEntry =
    stepColumns.find((c) => c.phase.phase === 'PLL' || c.phase.phase === 'ZBLL') ?? null;

  const seekMove = (idx: number) => {
    setPlaying(false);
    setPlayIdx(idx);
  };

  const toggleExpand = (key: string, startMoveIdx: number) => {
    seekMove(startMoveIdx);
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleCopyScrambleClick = () => {
    if (!effectiveScramble) return;
    onCopyScramble(effectiveScramble);
    setCopiedScramble(true);
    if (copyFeedbackTimerRef.current !== null) {
      window.clearTimeout(copyFeedbackTimerRef.current);
    }
    copyFeedbackTimerRef.current = window.setTimeout(() => {
      setCopiedScramble(false);
      copyFeedbackTimerRef.current = null;
    }, 1800);
  };

  const handleCopyReconstruction = () => {
    const lines: string[] = [
      `Scramble: ${effectiveScramble || '(Hand Scramble)'}`,
      `Time: ${formatTimeMs(effTime)}${solve.penalty === '+2' ? '+' : ''} | TPS: ${solve.tps?.toFixed(2) ?? '-'} | Turns: ${solve.stm ?? '-'}`,
    ];
    for (const p of phases) {
      const ts = moves.slice(p.startMoveIdx, p.endMoveIdx).map((m) => m.timestampMs);
      const collapsed = collapsePhysicalMoves(p.moves, {
        timestampsMs: ts.length === p.moves.length ? ts : undefined,
        collapseSlices: true,
        gyroFrames: detail?.gyroFrames,
        solveStartTimestampMs: moves[0]?.timestampMs,
      });
      const mStr = formatAlgString(
        (collapsed.length > 0 ? collapsed.map((c) => c.move) : p.moves).join(' '),
        settings.wcaNotation,
      );
      const phaseLabel =
        p.phase === 'Cross' && p.phaseMerged
          ? 'X-Cross'
          : p.phase.startsWith('F2L') && p.phaseMerged
            ? `${p.phase}+`
            : p.phase;
      lines.push(`${phaseLabel} [${(p.durationMs / 1000).toFixed(2)}s]: ${mStr}`);
    }
    void navigator.clipboard?.writeText(lines.join('\n')).catch(() => {});
    showToast('Đã copy toàn bộ reconstruction!', 'optimal');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center md:p-6 bg-black/75 backdrop-blur-xs sheet-backdrop-enter"
      role="dialog"
      aria-modal="true"
      aria-labelledby="solve-detail-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        data-testid="solve-detail-modal"
        className="sheet-slide-up-enter w-full md:max-w-[940px] max-h-[92dvh] md:max-h-[88vh] overflow-y-auto rounded-t-[28px] md:rounded-[28px] border-t md:border border-[var(--color-border)] bg-[#16181B] p-5 md:p-7 shadow-2xl"
        style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}
      >
        <div className="flex flex-col gap-5 md:gap-6">
          <div className="mx-auto h-1 w-10 rounded-full bg-[var(--color-border-strong)] md:hidden" />

          {/* Header: #SolveNumber · Session · 3x3x3 CFOP */}
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-mono-tabular text-2xl md:text-3xl font-medium text-[var(--color-muted-foreground)]/75">
                #{solveNumber ?? '—'}
              </p>
              <div className="mt-1 flex items-center gap-2">
                <h2
                  id="solve-detail-title"
                  className="text-sm font-medium text-[var(--color-foreground-secondary)]"
                >
                  {sessionName}
                </h2>
                <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface-elevated)]/80 px-2.5 py-0.5 font-mono-tabular text-[11px] text-[var(--color-accent)]">
                  3x3x3 CFOP
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng chi tiết lượt giải"
              className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-full bg-[var(--color-surface-elevated)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* 6-Column Unified Metrics Strip on Desktop (4+2 on Mobile) */}
          <div className="grid grid-cols-4 md:grid-cols-6 gap-y-4 md:gap-y-0">
            <div className="pr-2 md:pr-4 border-r border-[var(--color-border)]/70">
              <p className="text-[11px] text-[var(--color-muted-foreground)]">Time</p>
              <div className="mt-1 flex flex-col items-start gap-1">
                <p className="font-mono-tabular text-base md:text-xl font-medium">
                  {solve.penalty === 'dnf' ? 'DNF' : formatTimeMs(solve.timeMs)}
                </p>
                {solve.penalty === '+2' && <Plus2Badge size="sm" />}
              </div>
            </div>
            <div className="px-2.5 md:px-4 border-r border-[var(--color-border)]/70">
              <p className="text-[11px] text-[var(--color-muted-foreground)]">TPS</p>
              <p className="mt-1 font-mono-tabular text-base md:text-xl font-medium">
                {solve.tps !== null ? solve.tps.toFixed(2) : '-'}
              </p>
            </div>
            <div className="px-2.5 md:px-4 border-r border-[var(--color-border)]/70">
              <p className="text-[11px] text-[var(--color-muted-foreground)]">Turns</p>
              <p className="mt-1 font-mono-tabular text-base md:text-xl font-medium">
                {solve.stm !== null ? solve.stm : '-'}
              </p>
            </div>
            <div className="pl-2.5 md:px-4 md:border-r md:border-[var(--color-border)]/70">
              <p
                className="text-[11px] text-[var(--color-muted-foreground)] inline-flex items-center gap-1"
                title="Tỷ lệ mượt mà khi xoay liên tục (không khựng nghỉ quá 260ms)"
              >
                <span>Fluency</span>
                <Info className="h-3 w-3 opacity-65" />
              </p>
              <p className="mt-1 font-mono-tabular text-base md:text-xl font-medium">
                {solve.fluencyPct != null ? `${solve.fluencyPct}%` : '-'}
              </p>
            </div>
            <div className="col-span-2 md:col-span-1 pr-3 md:px-4 border-r border-[var(--color-border)]/70">
              <p className="text-[11px] text-[var(--color-muted-foreground)]">Thời điểm</p>
              <p className="mt-1 font-mono-tabular text-sm md:text-lg font-medium leading-snug">
                {formatRelativeTime(solve.timestamp)}
              </p>
            </div>
            <div className="col-span-2 md:col-span-1 pl-3 md:pl-4">
              <p className="text-[11px] text-[var(--color-muted-foreground)]">Cube</p>
              <p className="mt-1 font-mono-tabular text-sm md:text-lg font-medium truncate">
                {solve.deviceName ?? (solve.isSmartCube ? 'GAN i4' : 'Timer thủ công')}
              </p>
            </div>
          </div>

          {/* Scramble Box + Copy Button + Full-Width Orange "Sử dụng scramble" */}
          {effectiveScramble && (
            <div
              data-testid="solve-scramble-card"
              className="shrink-0 rounded-2xl border border-[var(--color-border)]/80 bg-[#1C1E22] overflow-hidden"
            >
              <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  {isReconstructedScramble && (
                    <span className="inline-block rounded-full bg-[var(--color-surface-elevated)] px-2 py-0.5 text-[10px] text-[var(--color-muted-foreground)]">
                      Scramble tái tạo từ lượt giải
                    </span>
                  )}
                  <p
                    data-testid="solve-scramble-text"
                    className="font-mono-tabular text-sm md:text-[15px] leading-relaxed text-[var(--color-foreground)] select-all break-words"
                  >
                    {formatAlgString(effectiveScramble, settings.wcaNotation)}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="copy-scramble-btn"
                  onClick={handleCopyScrambleClick}
                  aria-label="Copy scramble"
                  title="Copy scramble"
                  className="min-h-10 shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3 text-xs font-medium text-[var(--color-muted-foreground)] hover:bg-[var(--color-surface-elevated)] hover:text-[var(--color-foreground)] cursor-pointer transition-colors"
                >
                  {copiedScramble ? (
                    <>
                      <Check className="h-4 w-4 text-[var(--color-optimal)]" />
                      <span className="text-[var(--color-optimal)]">Đã copy</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <button
                type="button"
                data-testid="use-scramble-btn"
                onClick={() => {
                  onUseScramble(effectiveScramble);
                  onClose();
                }}
                className="w-full min-h-11 border-t border-[var(--color-border)]/70 bg-[#23262C] hover:bg-[#2B2F36] text-xs md:text-sm font-semibold text-[var(--color-accent)] inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Sử dụng scramble này</span>
              </button>
            </div>
          )}

          {/* 4 Circular Action Buttons (+2, DNF, Delete, Share/Copy) */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onTogglePlus2}
                className={`h-11 w-11 rounded-full font-mono-tabular text-xs font-semibold transition-colors cursor-pointer ${
                  solve.penalty === '+2'
                    ? 'bg-[#B8500B] border border-[#E67E22]/50 text-white'
                    : 'bg-[#22252A] border border-[var(--color-border-subtle)] text-[var(--color-foreground-secondary)] hover:bg-[var(--color-surface-elevated)]'
                }`}
              >
                +2
              </button>
              <button
                type="button"
                onClick={onToggleDnf}
                className={`h-11 w-11 rounded-full font-mono-tabular text-xs font-semibold transition-colors cursor-pointer ${
                  solve.penalty === 'dnf'
                    ? 'bg-[var(--color-destructive)] text-white'
                    : 'bg-[#22252A] text-[var(--color-foreground)] hover:bg-[var(--color-muted)]'
                }`}
              >
                DNF
              </button>
              <button
                type="button"
                onClick={onDelete}
                aria-label="Xóa lượt giải"
                className="h-11 w-11 rounded-full bg-[#22252A] hover:bg-[var(--color-destructive)]/20 text-[var(--color-destructive)] inline-flex items-center justify-center cursor-pointer transition-colors"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={handleCopyReconstruction}
              aria-label="Copy reconstruction"
              title="Copy toàn bộ reconstruction"
              className="h-11 w-11 rounded-full bg-[#22252A] hover:bg-[var(--color-muted)] text-[var(--color-ble)] inline-flex items-center justify-center cursor-pointer transition-colors"
            >
              <Share2 className="h-4 w-4" />
            </button>
          </div>

          {/* UNIFIED 2-COLUMN REPLAY + RECONSTRUCTION CARD (Side-by-side on Desktop, Stacked with Tabs on Mobile) */}
          {moves.length > 0 ? (
            <div
              className={`rounded-2xl border border-[var(--color-border)]/80 bg-[#111316] overflow-hidden ${
                phases.length > 0
                  ? 'md:grid md:grid-cols-[1.15fr_1fr] md:divide-x md:divide-[var(--color-border)]/60'
                  : ''
              }`}
            >
              <SolveReplayCard
                solveTimeMs={solve.timeMs}
                moves={moves}
                phases={phases}
                totalPhaseMs={totalPhaseMs}
                replayStates={replayStates}
                playIdx={playIdx}
                playing={playing}
                speed={speed}
                replayGyro={replayGyro}
                hasRecordedGyro={hasRecordedGyro}
                activeReplayQuat={activeReplayQuat}
                currentReplayMs={currentReplayMs}
                thumbPct={thumbPct}
                onCycleSpeed={() => setSpeedIdx((i) => (i + 1) % PLAYBACK_SPEEDS.length)}
                onToggleGyro={() => setReplayGyro((v) => !v)}
                onSeek={seekMove}
                onTogglePlay={() => {
                  if (playIdx >= moves.length) setPlayIdx(0);
                  setPlaying((p) => !p);
                }}
              />

              {/* MOBILE-ONLY Segmented Switcher */}
              {phases.length > 0 && (
                <div className="md:hidden border-t border-[var(--color-border)]/60 p-3">
                  <div className="grid grid-cols-2 rounded-full bg-[var(--color-background)] p-1 border border-[var(--color-border)]">
                    <button
                      type="button"
                      onClick={() => setTab('reconstruction')}
                      className={`min-h-11 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                        tab === 'reconstruction'
                          ? 'bg-[var(--color-surface-elevated)] text-[var(--color-foreground)]'
                          : 'text-[var(--color-muted-foreground)]'
                      }`}
                    >
                      Reconstruction
                    </button>
                    <button
                      type="button"
                      data-testid="step-analysis-tab-btn"
                      onClick={() => setTab('steps')}
                      className={`min-h-11 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                        tab === 'steps'
                          ? 'bg-[var(--color-surface-elevated)] text-[var(--color-foreground)]'
                          : 'text-[var(--color-muted-foreground)]'
                      }`}
                    >
                      Step analysis
                    </button>
                  </div>
                </div>
              )}

              {phases.length > 0 && (
                <ReconstructionPanel
                  visibleOnMobile={tab === 'reconstruction'}
                  crossEntry={crossEntry}
                  f2lEntries={f2lEntries}
                  f2lTotalMs={f2lTotalMs}
                  ollEntry={ollEntry}
                  pllEntry={pllEntry}
                  moves={moves}
                  gyroFrames={detail?.gyroFrames}
                  playIdx={playIdx}
                  findingByPhase={findingByPhase}
                  lookupIndex={lookupIndex}
                  expandedKeys={expandedKeys}
                  wcaNotation={settings.wcaNotation}
                  showChessQualityTags={settings.showChessQualityTags}
                  onToggleExpand={toggleExpand}
                  onSeekMove={seekMove}
                  onOpenCase={handleOpenCaseInAlgorithms}
                  onPracticeCase={(caseId, direction, caseLabel) => {
                    void handlePracticePhaseCase(caseId, direction, caseLabel);
                  }}
                  onStarFinding={onStarFinding}
                  onCopyReconstruction={handleCopyReconstruction}
                />
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-[var(--color-border)] bg-[#111316] p-4 text-xs text-[var(--color-muted-foreground)]">
              Lượt giải này được bấm thủ công (không có move stream từ GAN i4) nên không có 3D Replay &amp; phân tích CFOP từng bước.
            </div>
          )}

          {/* FULL-WIDTH STEP ANALYSIS MATRIX */}
          {phases.length > 0 && (
            <StepAnalysisMatrix
              visibleOnMobile={tab === 'steps'}
              stepColumns={stepColumns}
              activePhaseIdx={activePhaseIdx}
              totalRecogMs={totalRecogMs}
              totalExecMs={totalExecMs}
              recogPct={recogPct}
              execPct={execPct}
              runningMs={runningMs}
              totalTurns={totalTurns}
              overallTps={overallTps}
              onSelectPhase={seekMove}
              onOpenCase={handleOpenCaseInAlgorithms}
            />
          )}
        </div>
      </div>
    </div>
  );
}
