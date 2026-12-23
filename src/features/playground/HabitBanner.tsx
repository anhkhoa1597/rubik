import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clock, Sparkles, TriangleAlert } from 'lucide-react';
import { formatAlgString, type DirectionId } from '../../modules/cube-engine';
import { type PostSolveSuggestion, type SuggestionReason } from '../../modules/cfop-analyzer';
import { type SolveDetailRecord } from '../../modules/storage-backup';
import { CaseSvgPreview } from '../algorithms/CaseSvgPreview';

interface HabitBannerProps {
  detail: SolveDetailRecord | null;
  suggestions: readonly PostSolveSuggestion[];
  wcaNotation?: boolean;
  autoDismissMs?: number;
  onAcceptSuggestion: (suggestion: PostSolveSuggestion) => void;
  onDismissSuggestion: () => void;
  onOpenAnalysis: () => void;
  onOpenCase?: (caseId: string, direction: DirectionId) => void;
}

const REASON_META: Record<
  SuggestionReason,
  { label: string; icon: typeof TriangleAlert; textCls: string }
> = {
  forgot_or_wrong: {
    label: 'Quên / Lệch alg',
    icon: TriangleAlert,
    textCls: 'text-[var(--color-accent)]',
  },
  too_slow: {
    label: 'Xoay chậm',
    icon: Clock,
    textCls: 'text-[var(--color-warning)]',
  },
  learn_optimal: {
    label: 'Học tối ưu',
    icon: Sparkles,
    textCls: 'text-[var(--color-ble)]',
  },
};

export function HabitBanner({
  detail,
  suggestions,
  wcaNotation = false,
  autoDismissMs = 14000,
  onAcceptSuggestion,
  onDismissSuggestion,
  onOpenAnalysis,
  onOpenCase,
}: HabitBannerProps) {
  const top = suggestions[0] ?? null;
  const [remainingMs, setRemainingMs] = useState(autoDismissMs);
  const [paused, setPaused] = useState(false);
  const dismissedIdRef = useRef<string | null>(null);
  const onDismissRef = useRef(onDismissSuggestion);
  onDismissRef.current = onDismissSuggestion;

  // Reset countdown cleanly whenever a new suggestion becomes active
  useEffect(() => {
    setRemainingMs(autoDismissMs);
    dismissedIdRef.current = null;
  }, [top?.id, autoDismissMs]);

  // Smooth draining progress bar (pauses while hovering / touching / focused)
  useEffect(() => {
    if (!top || autoDismissMs <= 0 || paused) return;

    const tickMs = 50;
    const id = window.setInterval(() => {
      setRemainingMs((prev) => {
        const next = Math.max(0, prev - tickMs);
        if (next === 0 && dismissedIdRef.current !== top.id) {
          dismissedIdRef.current = top.id;
          window.setTimeout(() => onDismissRef.current(), 0);
        }
        return next;
      });
    }, tickMs);

    return () => window.clearInterval(id);
  }, [top, autoDismissMs, paused]);

  // 1. Primary Acubemy-style Floating Bottom Overlay Card (0px layout shift!)
  if (top) {
    const meta = REASON_META[top.reason];
    const ReasonIcon = meta.icon;
    const progressPct =
      autoDismissMs > 0 ? Math.max(0, Math.min(100, (remainingMs / autoDismissMs) * 100)) : 100;
    const dirLabel = top.mode === 'angle' ? `${top.direction}°` : top.direction;
    const displayAlg = formatAlgString(top.recommendedAlg, wcaNotation);

    return (
      <div
        data-testid="habit-banner-overlay"
        className="fixed bottom-[calc(4.65rem+env(safe-area-inset-bottom))] sm:bottom-6 inset-x-0 z-40 flex justify-center px-3 pointer-events-none"
      >
        <div
          data-testid="habit-banner"
          role="region"
          aria-label={`Gợi ý ôn tập: ${top.caseName}`}
          onPointerEnter={() => setPaused(true)}
          onPointerLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
          className="pointer-events-auto scramble-banner-enter w-full max-w-[590px] rounded-[22px] border border-white/[0.08] bg-[#1C1F22]/96 backdrop-blur-md px-4 pt-3.5 pb-3 sm:px-5 sm:pt-4 sm:pb-3.5 shadow-[0_16px_44px_rgba(0,0,0,0.72)]"
        >
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
            {/* Top row on Mobile / Left+Center on Desktop: Case Diagram + Diagnostic Text */}
            <div className="flex items-center gap-3.5 flex-1 min-w-0">
              {/* Visual Case Diagram + Short Label (clickable to open case in Algorithms!) */}
              <button
                type="button"
                onClick={() => onOpenCase?.(top.caseId, top.direction)}
                title={`Mở trang công thức ${top.caseName}`}
                className="group shrink-0 flex flex-col items-center gap-1 min-w-[60px] rounded-xl p-1 -m-1 hover:bg-white/[0.05] cursor-pointer transition-colors"
              >
                <CaseSvgPreview
                  setup={top.setup}
                  size={56}
                  subset={top.subset}
                  direction={top.direction}
                  cameraSlot={top.previewCamera}
                />
                <span className="font-mono-tabular text-[11px] font-medium text-[var(--color-muted-foreground)] group-hover:text-[var(--color-accent)] whitespace-nowrap leading-none transition-colors">
                  {top.caseName} <span className="text-[var(--color-disabled)]">·</span> {dirLabel}
                </span>
              </button>

              {/* Diagnostic Copy + Compact Alg Hint */}
              <div className="flex-1 min-w-0 text-left">
                <div className="flex items-center gap-2 mb-0.5">
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-medium ${meta.textCls}`}
                  >
                    <ReasonIcon className="h-3 w-3 shrink-0" />
                    <span>{meta.label}</span>
                  </span>
                  {suggestions.length > 1 ? (
                    <span className="font-mono-tabular text-[11px] text-[var(--color-disabled)]">
                      1/{suggestions.length}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={onOpenAnalysis}
                      className="text-[11px] text-[var(--color-disabled)] hover:text-[var(--color-foreground)] cursor-pointer transition-colors"
                    >
                      · Phân tích
                    </button>
                  )}
                </div>

                <h3 className="text-[15px] font-semibold tracking-tight text-[var(--color-foreground)] leading-snug">
                  {top.title}
                </h3>

                <p className="mt-0.5 text-xs leading-relaxed text-[var(--color-muted-foreground)]">
                  {top.descriptionLead}
                  <span className="font-medium text-[var(--color-accent)]">
                    {top.descriptionAccent}
                  </span>
                </p>

                {displayAlg && (
                  <p className="mt-1 font-mono-tabular text-[11px] text-[var(--color-disabled)] truncate">
                    {displayAlg}
                  </p>
                )}
              </div>
            </div>

            {/* 2-Row Stacked Action Pills (matching Acubemy: primary Practice [R4] top, Dismiss [L4] bottom) */}
            <div className="shrink-0 flex flex-col gap-2 w-full sm:w-[148px]">
              <button
                type="button"
                data-testid="suggestion-accept-btn"
                onClick={() => onAcceptSuggestion(top)}
                className="w-full min-h-10 rounded-full bg-[var(--color-accent-soft)] hover:bg-[var(--color-accent-soft-hover)] active:scale-[0.98] border border-[var(--color-accent-edge)] px-3.5 text-[13px] font-medium text-[var(--color-accent)] transition-all cursor-pointer inline-flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <span>Luyện ngay</span>
                <span className="font-mono-tabular text-[11px] opacity-90">[R4]</span>
              </button>

              <button
                type="button"
                data-testid="suggestion-dismiss-btn"
                onClick={onDismissSuggestion}
                className="w-full min-h-10 rounded-full bg-[var(--color-surface-elevated)] hover:bg-[var(--color-surface-3)] active:scale-[0.98] border border-[var(--color-border)] px-3.5 text-[13px] font-medium text-[var(--color-foreground-secondary)] transition-all cursor-pointer inline-flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <span>Bỏ qua</span>
                <span className="font-mono-tabular text-[11px] text-[var(--color-muted-foreground)]">
                  [L4]
                </span>
              </button>
            </div>
          </div>

          {/* Sleek Bottom Draining Orange Progress Bar (matching Acubemy) */}
          <div
            aria-hidden="true"
            className="mt-3 w-full h-[3px] rounded-full bg-white/[0.06] overflow-hidden"
          >
            <div
              data-testid="suggestion-progress-bar"
              className="h-full rounded-full bg-[var(--color-accent)] transition-[width] duration-75 ease-linear"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>
    );
  }

  // 2. Floating Non-Intrusive Positive Confirmation when user solved BETTER than saved alg (0px layout shift!)
  const better = detail?.habitFindings.filter((f) => f.verdict === 'better_than_saved') ?? [];
  if (better.length === 0) return null;

  return (
    <div className="fixed bottom-[calc(4.65rem+env(safe-area-inset-bottom))] sm:bottom-6 inset-x-0 z-40 flex justify-center px-3 pointer-events-none">
      <div
        data-testid="habit-banner-better"
        className="pointer-events-auto scramble-banner-enter w-full max-w-[540px] rounded-2xl border border-[var(--color-optimal)]/30 bg-[#18221D]/95 backdrop-blur-md px-4 py-2.5 shadow-[0_12px_32px_rgba(0,0,0,0.6)] flex items-center justify-between gap-2.5 text-xs"
      >
        <div className="flex items-center gap-2 text-[var(--color-optimal)] min-w-0">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span className="truncate">
            Xoay tối ưu hơn công thức đã lưu ({better.map((b) => `${b.caseId} [${b.direction}]`).join(', ')}) — không cần ôn lại.
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenAnalysis}
          className="min-h-9 px-2.5 rounded-lg border border-[var(--color-border)] text-xs text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer shrink-0"
        >
          Chi tiết
        </button>
      </div>
    </div>
  );
}
