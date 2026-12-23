import { useMemo, useState } from 'react';
import {
  Brain,
  Clock,
  EyeOff,
  FolderPlus,
  Play,
  RefreshCw,
  Repeat,
  Settings2,
  Shuffle,
  Sparkles,
  Target,
} from 'lucide-react';
import {
  resolveDirectionalCase,
  type CatalogCase,
} from '../../modules/alg-catalog';
import {
  type SmartSrsEvaluation,
  type SmartSrsReport,
  type SrsWeaknessReason,
  type TrainingMode,
  type TrainingQueueMode,
} from '../../modules/srs-training';
import { CaseSvgPreview } from '../algorithms/CaseSvgPreview';
import { formatQueueModeLabel } from './useTrainingStore';

type ReasonFilter = 'all' | 'alg_efficiency' | 'recognition' | 'execution' | 'memory';

interface SmartSrsPanelProps {
  report: SmartSrsReport;
  analyzedSolvesCount: number;
  allCases: readonly CatalogCase[];
  rescanning: boolean;
  queueMode: TrainingQueueMode;
  mode: TrainingMode;
  strictAlgMode: boolean;
  onSetQueueMode: (queueMode: TrainingQueueMode) => void;
  onSetMode: (mode: TrainingMode) => void;
  onSetStrictAlgMode: (strict: boolean) => void;
  onRescan: () => Promise<void>;
  onSnooze: (directionalId: string, days?: number) => Promise<void>;
  onPracticeSingle: (evaluation: SmartSrsEvaluation) => void;
  onPracticeList: (directionalIds: readonly string[], title?: string) => void;
  onSaveAsCustomDeck: (directionalIds: readonly string[], defaultName: string) => Promise<void>;
}

function matchesReasonFilter(ev: SmartSrsEvaluation, filter: ReasonFilter): boolean {
  if (filter === 'all') return true;
  const set = new Set<SrsWeaknessReason>(ev.reasons.map((r) => r.reason));
  if (filter === 'alg_efficiency') return set.has('habit_drift') || set.has('inefficient_stm');
  if (filter === 'recognition') return set.has('slow_recognition');
  if (filter === 'execution') return set.has('slow_execution');
  return set.has('fsrs_due') || set.has('regressing');
}

function severityBadgeClass(severity: 'high' | 'medium' | 'low'): string {
  if (severity === 'high') {
    return 'border-[var(--color-destructive)]/40 bg-[var(--color-destructive)]/12 text-[#FCA5A5]';
  }
  if (severity === 'medium') {
    return 'border-[var(--color-accent)]/40 bg-[var(--color-accent)]/12 text-[var(--color-accent)]';
  }
  return 'border-[var(--color-ble)]/40 bg-[var(--color-ble)]/12 text-[#93C5FD]';
}

export function SmartSrsPanel({
  report,
  analyzedSolvesCount,
  allCases,
  rescanning,
  queueMode,
  mode,
  strictAlgMode,
  onSetQueueMode,
  onSetMode,
  onSetStrictAlgMode,
  onRescan,
  onSnooze,
  onPracticeSingle,
  onPracticeList,
  onSaveAsCustomDeck,
}: SmartSrsPanelProps) {
  const [reasonFilter, setReasonFilter] = useState<ReasonFilter>('all');
  const [expanded, setExpanded] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);

  const caseById = useMemo(() => new Map(allCases.map((c) => [c.id, c])), [allCases]);

  const filterCounts = useMemo(() => {
    const recs = report.recommendations;
    return {
      all: recs.length,
      alg_efficiency: recs.filter((r) => matchesReasonFilter(r, 'alg_efficiency')).length,
      recognition: recs.filter((r) => matchesReasonFilter(r, 'recognition')).length,
      execution: recs.filter((r) => matchesReasonFilter(r, 'execution')).length,
      memory: recs.filter((r) => matchesReasonFilter(r, 'memory')).length,
    };
  }, [report.recommendations]);

  const filteredRecs = useMemo(
    () => report.recommendations.filter((r) => matchesReasonFilter(r, reasonFilter)),
    [report.recommendations, reasonFilter],
  );

  const visibleRecs = expanded ? filteredRecs : filteredRecs.slice(0, 6);
  const modeLabel = formatQueueModeLabel(queueMode);

  const filterChips = (
    [
      ['all', 'Tất cả', filterCounts.all],
      ['alg_efficiency', 'Quán tính / Dư bước', filterCounts.alg_efficiency],
      ['recognition', 'Khựng nhận diện', filterCounts.recognition],
      ['execution', 'Xoay chậm', filterCounts.execution],
      ['memory', 'Đến hạn FSRS', filterCounts.memory],
    ] as const
  ).filter(([id, , count]) => id === 'all' || count > 0);

  return (
    <section
      data-testid="smart-srs-panel"
      aria-label="Phân tích SRS thông minh từ lịch sử giải"
      className="space-y-4"
    >
      {/* Hero Summary Card — Single Primary CTA + Collapsible Session Options */}
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Brain className="h-4 w-4 text-[var(--color-accent)] shrink-0" />
              <h2 className="text-base sm:text-lg font-semibold text-[var(--color-foreground)]">
                {report.recommendations.length > 0
                  ? `${report.recommendations.length} thế cần ôn hôm nay`
                  : report.trackedCasesCount > 0
                    ? 'Tất cả công thức đang ổn định'
                    : 'Chưa có dữ liệu ôn SRS'}
              </h2>
              {report.top5EstimatedSaveMs >= 300 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-optimal)]/15 border border-[var(--color-optimal)]/35 px-2.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-[var(--color-optimal)]">
                  <Sparkles className="h-3 w-3" />
                  <span>Tiết kiệm ~{(report.top5EstimatedSaveMs / 1000).toFixed(2)}s</span>
                </span>
              )}
            </div>

            <p className="font-mono-tabular text-xs text-[var(--color-muted-foreground)] leading-relaxed">
              Phân tích từ <strong className="text-[var(--color-foreground)]">{analyzedSolvesCount}</strong> lượt giải
              {report.trackedCasesCount > 0 && (
                <>
                  {' · '}Đã gặp <strong className="text-[var(--color-foreground)]">{report.trackedCasesCount}</strong> thế
                  {' · '}Ổn định <strong className="text-[var(--color-optimal)]">{report.masteredCount}</strong>
                </>
              )}
            </p>
          </div>

          {/* Secondary Utility Actions */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={rescanning}
              onClick={() => void onRescan()}
              aria-label="Quét lại lịch sử giải"
              title="Quét lại lịch sử giải"
              className="min-h-10 px-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] hover:border-[var(--color-border-strong)] text-xs font-medium text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60 transition-colors"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[var(--color-accent)] ${rescanning ? 'animate-spin' : ''}`}
              />
              <span>{rescanning ? 'Đang quét...' : 'Quét lại'}</span>
            </button>

            {filteredRecs.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  void onSaveAsCustomDeck(
                    filteredRecs.slice(0, 20).map((r) => r.directionalId),
                    `SRS ưu tiên (${new Date().toLocaleDateString('vi-VN')})`,
                  )
                }
                aria-label="Lưu thành phiên riêng"
                title="Lưu danh sách cần ôn này thành phiên riêng"
                className="min-h-10 px-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] hover:border-[var(--color-accent)]/60 text-xs font-medium text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <FolderPlus className="h-3.5 w-3.5 text-[var(--color-accent)]" />
                <span className="hidden sm:inline">Lưu thành phiên riêng</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setOptionsOpen((v) => !v)}
              aria-expanded={optionsOpen}
              aria-label="Tùy chọn phiên ôn SRS"
              title="Tùy chọn cách chạy & gợi ý"
              className={`min-h-10 px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                optionsOpen
                  ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/12 text-[var(--color-accent)]'
                  : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
              }`}
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span className="font-mono-tabular">{modeLabel}</span>
            </button>
          </div>
        </div>

        {/* Progressive Disclosure: Compact Session Options (hidden by default!) */}
        {optionsOpen && (
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] p-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-[var(--color-muted-foreground)]">
                  Kiểu chạy bài ôn
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ['random', 'Ngẫu nhiên', Shuffle],
                      ['loop', 'Lặp vòng', Repeat],
                      ['drill', 'Drill', Target],
                    ] as const
                  ).map(([id, label, Icon]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onSetQueueMode(id)}
                      className={`min-h-10 px-2 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                        queueMode === id
                          ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-accent)] font-semibold'
                          : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-[var(--color-muted-foreground)]">
                  Mức gợi ý
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ['auto', 'Tự động'],
                      ['learn', 'Learn'],
                      ['drill', 'Blind'],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => onSetMode(m)}
                      className={`min-h-10 px-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                        mode === m
                          ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-accent)] font-semibold'
                          : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--color-border)]/70">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--color-foreground)]">
                  Bắt buộc đúng công thức (Strict Alg)
                </p>
                <p className="text-[11px] text-[var(--color-muted-foreground)]">
                  Chống xoay lại theo quán tính cũ · Chuẩn hiện tại: F2L{' '}
                  {(report.benchmarks.f2lRecogMs / 1000).toFixed(2)}s · OLL{' '}
                  {(report.benchmarks.ollRecogMs / 1000).toFixed(2)}s · PLL{' '}
                  {(report.benchmarks.pllRecogMs / 1000).toFixed(2)}s
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-label="Bật hoặc tắt chế độ Strict Alg"
                aria-checked={strictAlgMode}
                onClick={() => onSetStrictAlgMode(!strictAlgMode)}
                className="min-h-11 min-w-12 inline-flex items-center justify-center shrink-0 cursor-pointer rounded-lg"
              >
                <span
                  className={`relative h-6 w-11 rounded-full transition-colors flex items-center ${
                    strictAlgMode ? 'bg-[var(--color-accent)]' : 'bg-[var(--color-muted)]'
                  }`}
                >
                  <span
                    className={`block h-4 w-4 rounded-full bg-white transition-transform ${
                      strictAlgMode ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Single Primary CTA */}
        {filteredRecs.length > 0 ? (
          <button
            type="button"
            onClick={() =>
              onPracticeList(
                filteredRecs.slice(0, 15).map((r) => r.directionalId),
                `Cần ôn SRS (${filteredRecs.length > 15 ? 'Top 15' : filteredRecs.length} thế)`,
              )
            }
            className="w-full min-h-12 px-4 rounded-xl bg-[var(--color-accent)] text-[var(--color-on-accent)] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:brightness-110 transition-all cursor-pointer"
          >
            <Play className="h-4 w-4" />
            <span>
              Bắt đầu ôn ngay ({Math.min(filteredRecs.length, 15)} thế · {modeLabel})
            </span>
          </button>
        ) : (
          <p className="text-xs text-[var(--color-muted-foreground)] leading-relaxed">
            {report.trackedCasesCount > 0
              ? 'Mọi thế bạn đã gặp đang ở trạng thái tốt và trí nhớ FSRS còn cao. Cứ tiếp tục giải ở Playground, hệ thống sẽ tự gom thế yếu vào đây.'
              : 'Hoàn thành vài lượt giải với GAN i4 ở Playground để hệ thống tự chấm từng pha F2L / OLL / PLL và xếp hàng ôn tập thông minh cho bạn.'}
          </p>
        )}
      </div>

      {/* Diagnostic Filter Chips (only non-empty categories, shown when >1 category exists) */}
      {report.recommendations.length > 0 && filterChips.length > 2 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {filterChips.map(([id, label, count]) => {
            const active = reasonFilter === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setReasonFilter(id);
                  setExpanded(false);
                }}
                className={`min-h-9 px-3 rounded-full text-xs font-medium whitespace-nowrap shrink-0 border cursor-pointer transition-colors ${
                  active
                    ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-accent)] font-semibold'
                    : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                }`}
              >
                {label} ({count})
              </button>
            );
          })}
        </div>
      )}

      {/* Compact Scannable Case Rows */}
      {visibleRecs.length > 0 && (
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] divide-y divide-[var(--color-border)]/70 overflow-hidden">
          {visibleRecs.map((ev) => {
            const baseCase = caseById.get(ev.caseId);
            const resolved = baseCase ? resolveDirectionalCase(baseCase, ev.direction) : null;
            const displayName = baseCase?.name ?? ev.caseId;
            const dirLabel = baseCase?.mode === 'angle' ? `${ev.direction}°` : ev.direction;
            const ps = ev.card.playgroundStats;
            const primaryReason = ev.reasons[0];
            const extraReasonsCount = Math.max(0, ev.reasons.length - 1);

            return (
              <div
                key={ev.directionalId}
                data-testid={`smart-srs-row-${ev.directionalId}`}
                className="p-3 sm:px-4 flex items-center justify-between gap-3 hover:bg-[var(--color-surface-elevated)]/40 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {resolved && (
                    <div className="shrink-0 rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] p-1">
                      <CaseSvgPreview
                        setup={resolved.previewSetup}
                        size={42}
                        subset={resolved.subset}
                        direction={resolved.direction}
                        cameraSlot={resolved.previewCamera}
                      />
                    </div>
                  )}

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono-tabular text-sm font-semibold text-[var(--color-foreground)]">
                        {displayName}
                      </span>
                      <span className="rounded-md bg-[var(--color-surface-elevated)] px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-[var(--color-accent)]">
                        {dirLabel}
                      </span>
                      {primaryReason && (
                        <span
                          title={ev.reasons.map((r) => r.detail).join(' · ')}
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${severityBadgeClass(primaryReason.severity)}`}
                        >
                          {primaryReason.label}
                          {extraReasonsCount > 0 ? ` +${extraReasonsCount}` : ''}
                        </span>
                      )}
                    </div>

                    <p className="font-mono-tabular text-[11px] text-[var(--color-muted-foreground)] truncate">
                      {ps && ps.encounters > 0 ? (
                        <>
                          {ps.avgStm}/{ps.expectedStm} STM · {(ps.avgRecogMs / 1000).toFixed(2)}s ·{' '}
                          {ps.avgTps} TPS
                          {' · '}
                        </>
                      ) : null}
                      <span className="inline-flex items-center gap-0.5">
                        <Clock className="inline h-3 w-3 -mt-0.5" /> Nhớ ~{ev.retrievabilityPct}%
                      </span>
                    </p>
                  </div>
                </div>

                {/* Clean Row Actions */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onPracticeSingle(ev)}
                    className="min-h-10 px-3 rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-background)] hover:border-[var(--color-accent)] hover:text-[var(--color-accent)] text-xs font-semibold text-[var(--color-foreground)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                  >
                    <Play className="h-3.5 w-3.5 text-[var(--color-accent)]" />
                    <span>{ev.recommendedMode === 'learn' ? 'Học' : 'Drill'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onSnooze(ev.directionalId, 3)}
                    title="Tạm ẩn khỏi danh sách cần ôn trong 3 ngày"
                    aria-label={`Tạm ẩn ${displayName} ${dirLabel} 3 ngày`}
                    className="min-h-10 min-w-10 inline-flex items-center justify-center rounded-xl border border-transparent hover:border-[var(--color-border)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer transition-colors"
                  >
                    <EyeOff className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}

          {filteredRecs.length > 6 && (
            <div className="p-2.5 flex justify-center">
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="min-h-10 px-4 rounded-xl text-xs font-medium text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] hover:bg-[var(--color-background)] cursor-pointer transition-colors"
              >
                {expanded
                  ? 'Thu gọn danh sách'
                  : `Xem thêm ${filteredRecs.length - 6} công thức cần ôn`}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
