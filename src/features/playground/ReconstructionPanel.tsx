import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Copy,
  Dumbbell,
  Info,
  Star,
} from 'lucide-react';
import {
  collapsePhysicalMoves,
  formatAlgString,
  type DirectionId,
} from '../../modules/cube-engine';
import type { CaseLookupIndex } from '../../modules/alg-catalog';
import type {
  HabitFindingRecord,
  PhaseBreakdownRecord,
  TimedGyroFrame,
  TimedMove,
} from '../../modules/storage-backup';
import {
  F2lSlotColorIcon,
  QualityBadge,
} from './solveAnalysisBadges';
import {
  QUALITY_META,
  getCoachingMessage,
  type StepColumnEntry,
} from './solveAnalysisUtils';

export interface ReconstructionPanelProps {
  visibleOnMobile: boolean;
  crossEntry: StepColumnEntry | null;
  f2lEntries: readonly StepColumnEntry[];
  f2lTotalMs: number;
  ollEntry: StepColumnEntry | null;
  pllEntry: StepColumnEntry | null;
  moves: readonly TimedMove[];
  gyroFrames?: readonly TimedGyroFrame[];
  playIdx: number;
  findingByPhase: ReadonlyMap<string, HabitFindingRecord>;
  lookupIndex: CaseLookupIndex | null;
  expandedKeys: Readonly<Record<string, boolean>>;
  wcaNotation: boolean;
  showChessQualityTags: boolean;
  onToggleExpand: (key: string, startMoveIdx: number) => void;
  onSeekMove: (idx: number) => void;
  onOpenCase: (caseId: string, direction?: DirectionId) => void;
  onPracticeCase: (caseId: string, direction: DirectionId, caseLabel: string) => void;
  onStarFinding: (finding: HabitFindingRecord) => void;
  onCopyReconstruction: () => void;
}

export function ReconstructionPanel({
  visibleOnMobile,
  crossEntry,
  f2lEntries,
  f2lTotalMs,
  ollEntry,
  pllEntry,
  moves,
  gyroFrames,
  playIdx,
  findingByPhase,
  lookupIndex,
  expandedKeys,
  wcaNotation,
  showChessQualityTags,
  onToggleExpand,
  onSeekMove,
  onOpenCase,
  onPracticeCase,
  onStarFinding,
  onCopyReconstruction,
}: ReconstructionPanelProps) {
  const renderStepCallout = (
    p: PhaseBreakdownRecord,
    finding: HabitFindingRecord | undefined,
    recommendedAlg: string | null,
    caseLabel: string | null,
  ) => {
    const message = getCoachingMessage(p, finding);
    const formattedRec = recommendedAlg
      ? formatAlgString(recommendedAlg, wcaNotation)
      : null;

    if (!message && !formattedRec) return null;

    const tag = p.qualityTag && p.qualityTag !== 'neutral' ? p.qualityTag : null;
    const meta = tag ? QUALITY_META[tag] : null;
    const Icon = meta ? meta.icon : Info;

    return (
      <div
        data-testid={`step-callout-${p.phase}`}
        className={`mt-2 rounded-2xl border p-3.5 flex items-start gap-3 text-left ${
          meta ? meta.calloutCls : 'bg-[var(--color-surface)] border-[var(--color-border)]'
        }`}
      >
        <Icon
          className={`h-6 w-6 shrink-0 mt-0.5 ${
            meta ? meta.iconCls : 'text-[var(--color-muted-foreground)]'
          }`}
        />
        <div className="min-w-0 flex-1 space-y-2 text-xs leading-relaxed">
          {message && (
            <p className={meta ? meta.textCls : 'text-[var(--color-foreground)]'}>{message}</p>
          )}
          {formattedRec && (
            <p className={meta ? meta.textCls : 'text-[var(--color-foreground)]'}>
              <span className="opacity-80">Công thức đề xuất: </span>
              <span className="font-mono-tabular font-semibold">{formattedRec}</span>
            </p>
          )}
          {p.caseId && p.direction && (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onPracticeCase(p.caseId!, p.direction!, caseLabel ?? p.caseId!);
                }}
                className="min-h-9 px-3 rounded-xl bg-black/30 hover:bg-black/45 border border-white/10 text-[11px] font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Dumbbell className="h-3.5 w-3.5 text-[var(--color-accent)]" />
                <span>Luyện case này</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenCase(p.caseId!, p.direction);
                }}
                className="min-h-9 px-2.5 rounded-xl bg-black/30 hover:bg-black/45 border border-white/10 text-[11px] font-medium text-[var(--color-foreground)] inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <span>Xem công thức</span>
                <ArrowUpRight className="h-3.5 w-3.5 text-[var(--color-accent)]" />
              </button>
              {finding && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onStarFinding(finding);
                  }}
                  className="min-h-9 px-2.5 rounded-xl bg-black/30 hover:bg-black/45 border border-white/10 text-[11px] font-medium text-[var(--color-accent)] inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <Star className="h-3.5 w-3.5" />
                  <span>Gắn sao *</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderInteractiveMoves = (p: PhaseBreakdownRecord, indented = false) => {
    const phaseTimestamps = moves
      .slice(p.startMoveIdx, p.endMoveIdx)
      .map((m) => m.timestampMs);
    const collapsed = collapsePhysicalMoves(p.moves, {
      timestampsMs: phaseTimestamps.length === p.moves.length ? phaseTimestamps : undefined,
      collapseSlices: true,
      gyroFrames,
      solveStartTimestampMs: moves[0]?.timestampMs,
    });
    const displaySpans =
      collapsed.length > 0
        ? collapsed
        : p.moves.map((m, idx) => ({
            move: m,
            startIdx: idx,
            endIdx: idx + 1,
          }));

    return (
      <div
        className={`flex flex-wrap gap-x-1.5 gap-y-1 font-mono-tabular text-xs leading-relaxed ${
          indented ? 'pl-6' : ''
        }`}
      >
        {displaySpans.map((span, spanIdx) => {
          const globalStart = p.startMoveIdx + span.startIdx;
          const globalEnd = p.startMoveIdx + span.endIdx;
          const isCurrent =
            (moves.length > 0 && playIdx >= globalStart && playIdx < globalEnd) ||
            (playIdx > 0 &&
              playIdx === globalEnd &&
              playIdx === p.endMoveIdx &&
              spanIdx === displaySpans.length - 1 &&
              playIdx === moves.length);
          const displayTok = formatAlgString(span.move, wcaNotation);
          return (
            <button
              key={`${p.phase}-s-${globalStart}-${spanIdx}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSeekMove(globalStart);
              }}
              className={`rounded px-0.5 transition-colors cursor-pointer ${
                isCurrent
                  ? 'text-white font-bold bg-white/10'
                  : 'text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
              }`}
            >
              {displayTok}
            </button>
          );
        })}
      </div>
    );
  };

  const renderSingleStageRow = (
    entry: StepColumnEntry,
    titleText: string,
    isF2lSlot = false,
  ) => {
    const { key, phase: p, shortCaseName } = entry;
    const finding = findingByPhase.get(p.phase);
    const resolved = p.directionalId ? lookupIndex?.getByDirectionalId(p.directionalId) : null;
    const recommendedAlg = finding?.savedAlgMoves ?? resolved?.variants[0]?.moves ?? null;
    const isExpanded = Boolean(expandedKeys[key]);
    const hasDetails = Boolean(recommendedAlg || getCoachingMessage(p, finding));

    return (
      <div key={key} className="space-y-1.5">
        <div className="w-full min-h-11 flex items-center gap-2 rounded-xl px-1.5 py-1 -mx-1.5 hover:bg-[var(--color-background)]/60 transition-colors">
          <button
            type="button"
            onClick={() => onToggleExpand(key, p.startMoveIdx)}
            aria-expanded={isExpanded}
            className="flex items-center gap-2 min-h-9 text-left cursor-pointer"
          >
            {isF2lSlot && <F2lSlotColorIcon colors={p.slotColors} />}
            <span
              className={`font-mono-tabular font-semibold ${
                isF2lSlot ? 'text-xs tracking-wider' : 'text-sm'
              }`}
            >
              {titleText}
            </span>
            {showChessQualityTags && (
              <QualityBadge
                tag={p.qualityTag}
                hasRecommendation={Boolean(recommendedAlg)}
              />
            )}
          </button>
          {shortCaseName && p.caseId ? (
            <button
              type="button"
              data-testid={`case-link-recon-${p.phase}`}
              onClick={(e) => {
                e.stopPropagation();
                onOpenCase(p.caseId!, p.direction);
              }}
              title={`Mở công thức ${shortCaseName}`}
              aria-label={`Mở công thức ${shortCaseName}`}
              className="group inline-flex items-center gap-1 rounded-full bg-[var(--color-surface-elevated)] hover:bg-[var(--color-accent)]/20 border border-white/[0.06] hover:border-[var(--color-accent)]/45 px-2.5 py-0.5 font-mono-tabular text-[11px] text-[var(--color-foreground)] hover:text-[var(--color-accent)] cursor-pointer transition-colors shrink-0"
            >
              <span>{shortCaseName}</span>
              <ArrowUpRight
                className="h-3 w-3 opacity-55 group-hover:opacity-100 transition-opacity"
                aria-hidden="true"
              />
            </button>
          ) : shortCaseName ? (
            <span className="rounded-full bg-[var(--color-surface-elevated)] px-2.5 py-0.5 font-mono-tabular text-[11px] text-[var(--color-foreground)]">
              {shortCaseName}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => onToggleExpand(key, p.startMoveIdx)}
            aria-label={`Mở rộng chi tiết ${titleText}`}
            className="ml-auto flex-1 min-h-9 inline-flex items-center justify-end gap-1.5 text-[var(--color-muted-foreground)] cursor-pointer"
          >
            {isF2lSlot && (
              <span className="font-mono-tabular text-[11px]">
                {(p.durationMs / 1000).toFixed(2)}s
              </span>
            )}
            {hasDetails &&
              (isExpanded ? (
                <ChevronDown className="h-4 w-4 shrink-0" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0" />
              ))}
          </button>
        </div>

        {isExpanded && renderStepCallout(p, finding, recommendedAlg, shortCaseName)}

        {renderInteractiveMoves(p, isF2lSlot)}
      </div>
    );
  };

  return (
    <div
      data-testid="reconstruction-panel"
      className={`${
        visibleOnMobile ? 'flex' : 'hidden md:flex'
      } flex-col justify-between gap-4 p-4 md:p-5 border-t md:border-t-0 border-[var(--color-border)]/60 md:max-h-[540px] md:overflow-y-auto`}
    >
      <div className="space-y-4">
        {/* CROSS / X-CROSS */}
        {crossEntry &&
          renderSingleStageRow(
            crossEntry,
            `${crossEntry.phase.phaseMerged ? 'X-CROSS' : 'CROSS'} [${(crossEntry.phase.durationMs / 1000).toFixed(2)}]`,
          )}

        {/* F2L GROUPED WITH SLOT 1..4 & DUAL-COLOR SLOT ICONS */}
        {f2lEntries.length > 0 && (
          <div className="space-y-3 border-t border-[var(--color-border)]/60 pt-3">
            <p className="font-mono-tabular text-sm font-semibold">
              F2L [{(f2lTotalMs / 1000).toFixed(2)}]
            </p>
            <div className="space-y-3">
              {f2lEntries.map((entry, idx) => {
                const slotNum = entry.phase.phase.replace('F2L-', '') || String(idx + 1);
                const slotLabel = entry.phase.phaseMerged
                  ? `SLOT ${slotNum}+`
                  : `SLOT ${slotNum}`;
                return renderSingleStageRow(entry, slotLabel, true);
              })}
            </div>
          </div>
        )}

        {/* OLL */}
        {ollEntry && (
          <div className="border-t border-[var(--color-border)]/60 pt-3">
            {renderSingleStageRow(
              ollEntry,
              `OLL [${(ollEntry.phase.durationMs / 1000).toFixed(2)}]`,
            )}
          </div>
        )}

        {/* PLL / ZBLL */}
        {pllEntry && (
          <div className="border-t border-[var(--color-border)]/60 pt-3">
            {renderSingleStageRow(
              pllEntry,
              `${pllEntry.phase.phase} [${(pllEntry.phase.durationMs / 1000).toFixed(2)}]`,
            )}
          </div>
        )}
      </div>

      {/* Subtle Footer Action inside Reconstruction (matches Acubemy desktop) */}
      <div className="flex items-center justify-between border-t border-[var(--color-border)]/50 pt-3 text-xs text-[var(--color-muted-foreground)]">
        <span>Chạm bước bất kỳ để tua nhanh Replay</span>
        <button
          type="button"
          onClick={onCopyReconstruction}
          aria-label="Copy toàn bộ reconstruction"
          title="Copy reconstruction"
          className="min-h-9 min-w-9 inline-flex items-center justify-center rounded-lg hover:bg-[var(--color-surface-elevated)] hover:text-[var(--color-foreground)] cursor-pointer transition-colors"
        >
          <Copy className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
