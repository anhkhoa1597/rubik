import { useEffect, useMemo, useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Info,
  Plus,
  Star,
  Timer,
  X,
} from 'lucide-react';
import {
  AlgAnimator,
  chunkTriggers,
  countQtm,
  countStm,
  formatAlg,
  formatAlgString,
  getAlgStartSetup,
  parseAlg,
  type DirectionId,
} from '../../modules/cube-engine';
import {
  getAllDirectionsForMode,
  resolveDirectionalCase,
  type AlgVariant,
  type CatalogCase,
  type SkillLevelUsage,
} from '../../modules/alg-catalog';
import { type TrainingMode } from '../../modules/srs-training';
import {
  makeDirectionalId,
  resetCaseLearningProgress,
  type AlgPreferenceRecord,
  type CustomAlgVariantRecord,
  type ReviewLogRecord,
  type SrsCardRecord,
} from '../../modules/storage-backup';
import { useAppStore } from '../../stores/useAppStore';
import { CaseSvgPreview } from './CaseSvgPreview';

interface CaseDetailSheetProps {
  baseCase: CatalogCase | null;
  activeDirection: DirectionId;
  onChangeDirection: (dir: DirectionId) => void;
  prefsMap: ReadonlyMap<string, AlgPreferenceRecord>;
  srsMap: ReadonlyMap<string, SrsCardRecord>;
  onClose: () => void;
  onToggleStar: (caseId: string, dir: DirectionId, force?: boolean) => Promise<void>;
  onStarAll4: (baseCase: CatalogCase) => Promise<void>;
  onSelectVariant: (caseId: string, dir: DirectionId, variantId: string) => Promise<void>;
  onAddCustomVariant: (
    caseId: string,
    dir: DirectionId,
    variant: CustomAlgVariantRecord,
  ) => Promise<void>;
  onPracticeDirection: (baseCase: CatalogCase, dir: DirectionId, mode?: TrainingMode) => void;
  onProgressReset?: () => Promise<void>;
}

function computeMemorizationScore(srs: SrsCardRecord | undefined, starred: boolean): number {
  if (!srs) return starred ? 15 : 0;
  if (srs.stage === 'review') {
    const stab = srs.fsrsCard?.stability ?? 4;
    return Math.min(100, Math.round(70 + Math.min(30, stab * 3)));
  }
  if (srs.stage === 'fade') return Math.min(72, 45 + srs.stageStreak * 9);
  if (srs.stage === 'learn') return Math.min(45, 20 + srs.stageStreak * 8);
  return srs.reps > 0 ? 15 : 0;
}

function formatDueBadge(srs: SrsCardRecord | undefined): string {
  if (!srs) return 'Chưa lên lịch';
  if (srs.habitFlagged) return 'Cần sửa quán tính ngay';
  const diffHr = (srs.dueAt - Date.now()) / 3_600_000;
  if (diffHr <= 0) return 'Tới hạn ôn hôm nay';
  if (diffHr < 24) return `Sau ${Math.max(1, Math.round(diffHr))} giờ`;
  return `Sau ${Math.round(diffHr / 24)} ngày`;
}

function SkillUsagePopover({
  usage,
  onClose,
}: {
  usage: SkillLevelUsage;
  onClose: () => void;
}) {
  const rows: { badge: string; pct: number; label: string; pool: number }[] = [
    { badge: '<7.00s', pct: usage.sub7Pct, label: 'sub 7.00s', pool: Math.round(usage.sampleUsers * 0.04) },
    { badge: '<10.00s', pct: usage.sub10Pct, label: 'sub 10.00s', pool: Math.round(usage.sampleUsers * 0.16) },
    { badge: '<15.00s', pct: usage.sub15Pct, label: 'sub 15.00s', pool: Math.round(usage.sampleUsers * 0.45) },
    { badge: '<20.00s', pct: usage.sub20Pct, label: 'sub 20.00s', pool: Math.round(usage.sampleUsers * 0.62) },
    { badge: '>20.00s', pct: usage.over20Pct, label: 'trên 20.00s', pool: Math.round(usage.sampleUsers * 0.72) },
  ];

  return (
    <div
      className="mt-2 rounded-2xl border border-[var(--color-border-strong)] bg-[#F8FAFC] text-[#0F172A] p-4 shadow-2xl space-y-3"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-bold text-[#334155]">Thống kê mức độ sử dụng</p>
          <p className="mt-1 text-xs leading-relaxed">
            <strong className="font-mono-tabular">{usage.overallPct}%</strong> cuber chọn công thức này{' '}
            <span className="text-[#475569]">
              (ước tính ~{Math.round((usage.overallPct / 100) * usage.sampleUsers).toLocaleString()} / {usage.sampleUsers.toLocaleString()})
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng bảng thống kê"
          className="h-8 w-8 rounded-full bg-slate-200 hover:bg-slate-300 inline-flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-2.5 pt-1 border-t border-slate-200">
        <p className="text-xs font-bold text-[#475569]">Theo trình độ (Skill Levels)</p>
        {rows.map((r) => (
          <div key={r.badge} className="space-y-0.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#E11D48] px-2.5 py-0.5 font-mono-tabular text-[11px] font-bold text-white">
              <Timer className="h-3 w-3" />
              <span>{r.badge}</span>
            </span>
            <p className="text-xs text-[#1E293B]">
              <strong className="font-mono-tabular">{r.pct}%</strong> người chơi{' '}
              <strong>{r.label}</strong> dùng công thức này{' '}
              <span className="text-[#64748B]">
                ({Math.round((r.pct / 100) * r.pool)} / {r.pool})
              </span>
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CaseDetailSheet({
  baseCase,
  activeDirection,
  onChangeDirection,
  prefsMap,
  srsMap,
  onClose,
  onToggleStar,
  onStarAll4,
  onSelectVariant,
  onAddCustomVariant,
  onPracticeDirection,
  onProgressReset,
}: CaseDetailSheetProps) {
  const db = useAppStore((s) => s.db);
  const settings = useAppStore((s) => s.settings);
  const showToast = useAppStore((s) => s.showToast);

  const [show3D, setShow3D] = useState(false);
  const [showAllVariants, setShowAllVariants] = useState(false);
  const [activeScrambleIdx, setActiveScrambleIdx] = useState(0);
  const [openSkillPopoverId, setOpenSkillPopoverId] = useState<string | null>(null);
  const [customInput, setCustomInput] = useState('');
  const [customError, setCustomError] = useState<string | null>(null);
  const [addingCustom, setAddingCustom] = useState(false);
  const [caseLogs, setCaseLogs] = useState<ReviewLogRecord[]>([]);

  const directions = useMemo(
    () => (baseCase ? getAllDirectionsForMode(baseCase.mode) : []),
    [baseCase],
  );

  const safeDir = useMemo(() => {
    if (!baseCase) return activeDirection;
    return directions.includes(activeDirection) ? activeDirection : directions[0]!;
  }, [baseCase, directions, activeDirection]);

  const resolved = useMemo(
    () => (baseCase ? resolveDirectionalCase(baseCase, safeDir) : null),
    [baseCase, safeDir],
  );

  useEffect(() => {
    if (!resolved) {
      setCaseLogs([]);
      return;
    }
    setOpenSkillPopoverId(null);
    setShowAllVariants(false);
    setActiveScrambleIdx(0);
    void db.reviewLogs
      .where('directionalId')
      .equals(resolved.directionalId)
      .sortBy('timestamp')
      .then(setCaseLogs);
  }, [db, resolved]);

  const caseStats = useMemo(() => {
    if (caseLogs.length === 0) return { medianMs: null, fastestMs: null };
    const totals = caseLogs
      .map((l) => l.recogMs + l.execMs)
      .filter((t) => t > 0)
      .sort((a, b) => a - b);
    if (totals.length === 0) return { medianMs: null, fastestMs: null };
    return {
      medianMs: totals[Math.floor(totals.length / 2)]!,
      fastestMs: totals[0]!,
    };
  }, [caseLogs]);

  const solveTimesChart = useMemo(() => {
    if (caseLogs.length < 2) return null;
    const recent = caseLogs.slice(-36);
    const W = 340;
    const H = 140;
    const padL = 32;
    const padR = 10;
    const padT = 10;
    const padB = 20;
    const totals = recent.map((l) => (l.recogMs + l.execMs) / 1000);
    const recogs = recent.map((l) => l.recogMs / 1000);
    const execs = recent.map((l) => l.execMs / 1000);
    const maxSec = Math.max(2, Math.ceil(Math.max(...totals)));

    const toPath = (arr: number[]) =>
      arr
        .map((val, i) => {
          const x = padL + (i / Math.max(1, arr.length - 1)) * (W - padL - padR);
          const y = padT + (1 - val / maxSec) * (H - padT - padB);
          return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');

    return {
      W,
      H,
      padL,
      padR,
      padT,
      padB,
      maxSec,
      count: recent.length,
      totalPath: toPath(totals),
      recogPath: toPath(recogs),
      execPath: toPath(execs),
    };
  }, [caseLogs]);

  if (!baseCase || !resolved) return null;

  const pref = prefsMap.get(resolved.directionalId);
  const srs = srsMap.get(resolved.directionalId);
  const isStarred = pref?.starred ?? false;
  const memScore = computeMemorizationScore(srs, isStarred);
  const ringCircumference = 2 * Math.PI * 36;
  const ringOffset = ringCircumference * (1 - memScore / 100);

  const customAsVariants: AlgVariant[] = (pref?.customVariants ?? []).map((cv) => ({
    id: cv.id,
    moves: cv.moves,
    triggers: cv.triggers,
    stm: cv.stm,
    qtm: cv.qtm,
    usagePct: null,
    usageSource: 'custom',
    tags: cv.tags,
  }));

  const allVariants = [...customAsVariants, ...resolved.variants];
  const visibleVariants = showAllVariants ? allVariants : allVariants.slice(0, 5);
  const selectedVariantId = pref?.selectedVariantId ?? resolved.defaultVariantId;
  const activeVariant =
    allVariants.find((v) => v.id === selectedVariantId) ?? allVariants[0]!;

  const handleSaveCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const tokens = parseAlg(customInput);
      if (tokens.length === 0) {
        setCustomError('Hãy nhập ít nhất 1 bước xoay (ví dụ: R U R\' U\').');
        return;
      }
      const moves = formatAlg(tokens);
      const variant: CustomAlgVariantRecord = {
        id: `custom-${Date.now()}`,
        moves,
        triggers: chunkTriggers(tokens),
        stm: countStm(tokens),
        qtm: countQtm(tokens),
      };
      await onAddCustomVariant(baseCase.id, safeDir, variant);
      setCustomInput('');
      setCustomError(null);
      setAddingCustom(false);
    } catch {
      setCustomError('Ký hiệu nước xoay không hợp lệ.');
    }
  };

  const handleResetProgress = async () => {
    await resetCaseLearningProgress(db, resolved.directionalId);
    setCaseLogs([]);
    await onProgressReset?.();
    showToast(`Đã đặt lại tiến độ học của ${baseCase.name} [${safeDir}]`, 'info');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end bg-black/80 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="case-detail-title"
    >
      <div
        className="w-full sm:max-w-xl h-[94dvh] sm:h-full overflow-y-auto rounded-t-3xl sm:rounded-none sm:rounded-l-3xl border-t sm:border-t-0 sm:border-l border-[var(--color-border-strong)] bg-[var(--color-background)] p-5 flex flex-col gap-5 shadow-2xl"
        style={{ paddingBottom: 'max(2rem, env(safe-area-inset-bottom))' }}
      >
        {/* Top Navigation Bar (< Subset Cases | Case Name | Close) */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 px-2 -ml-2 inline-flex items-center gap-1 text-sm font-medium text-[var(--color-muted-foreground)] hover:text-[#F8FAFC] cursor-pointer rounded-lg hover:bg-white/[0.04] transition-colors"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span>{baseCase.subset} Cases</span>
          </button>

          <h2 id="case-detail-title" className="text-base sm:text-lg font-bold tracking-tight text-[#F8FAFC] truncate">
            {baseCase.name}{' '}
            <span className="font-tabular text-sm font-semibold text-[var(--color-accent)]">
              [{baseCase.mode === 'angle' ? `${safeDir}°` : safeDir}]
            </span>
          </h2>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng chi tiết công thức"
            className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-full border border-white/[0.07] bg-[var(--color-surface)] text-[var(--color-muted-foreground)] hover:text-[#F8FAFC] hover:bg-[var(--color-surface-elevated)] cursor-pointer transition-colors"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Visual Hero: Large Diagram OR Interactive 3D AlgAnimator */}
        <div className="relative flex flex-col items-center justify-center rounded-2xl border border-[var(--color-card-slate-border)] bg-[var(--color-card-slate)] p-5 shadow-[var(--shadow-card)]">
          <button
            type="button"
            onClick={() => setShow3D((v) => !v)}
            className="absolute top-3 right-3 min-h-10 px-3 rounded-full border border-white/[0.1] bg-[var(--color-background)]/80 hover:bg-[var(--color-surface-elevated)] text-xs font-medium inline-flex items-center gap-1.5 text-[#E4E9F4] cursor-pointer transition-colors"
          >
            <Box className="h-3.5 w-3.5 text-[var(--color-accent)]" aria-hidden="true" />
            <span>{show3D ? 'Sơ đồ 2D' : 'Mô phỏng 3D'}</span>
          </button>

          {show3D ? (
            <div className="w-full pt-8">
              <AlgAnimator
                alg={activeVariant.moves}
                setup={getAlgStartSetup(activeVariant.moves, resolved.setup)}
                topFace={baseCase.mode === 'slot' ? 'U' : 'D'}
                size={175}
              />
            </div>
          ) : (
            <div className="py-2">
              <CaseSvgPreview
                setup={getAlgStartSetup(activeVariant.moves, resolved.previewSetup)}
                size={148}
                subset={baseCase.subset}
                direction={safeDir}
                cameraSlot={resolved.previewCamera}
              />
            </div>
          )}
        </div>

        {/* Twin Warm Pill CTAs: Drill Algorithm | Learn Algorithm */}
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onPracticeDirection(baseCase, safeDir, 'drill')}
            className="min-h-12 rounded-full border border-[var(--color-accent)]/40 bg-[var(--color-accent)] hover:bg-[#FB9B4F] active:scale-[0.98] text-sm font-semibold text-[var(--color-on-accent)] cursor-pointer transition-all shadow-[0_4px_14px_rgba(250,140,56,0.25)]"
          >
            Drill Algorithm
          </button>
          <button
            type="button"
            onClick={() => onPracticeDirection(baseCase, safeDir, 'learn')}
            className="min-h-12 rounded-full border border-[var(--color-accent-edge)] bg-[var(--color-accent-soft)] hover:bg-[var(--color-accent-soft-hover)] active:scale-[0.98] text-sm font-semibold text-[var(--color-accent)] cursor-pointer transition-all"
          >
            Learn Algorithm
          </button>
        </div>

        {/* 2x2 Stats Grid: Case | Median Time | Fastest Time | Training */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-[var(--color-card-slate-border)] bg-[var(--color-card-slate)] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.11em] text-[#96A5BD]">Case</p>
            <p className="mt-1.5 text-sm font-bold text-[#F8FAFC] truncate">
              {baseCase.name}{' '}
              <span className="font-normal text-xs text-[#96A5BD]">
                {baseCase.group}
              </span>
            </p>
          </div>
          <div className="rounded-xl border border-[var(--color-card-slate-border)] bg-[var(--color-card-slate)] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.11em] text-[#96A5BD]">Median Time</p>
            <p className="mt-1.5 font-tabular text-sm font-bold text-[#F8FAFC]">
              {caseStats.medianMs !== null
                ? `${(caseStats.medianMs / 1000).toFixed(2)}s`
                : '—'}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--color-card-slate-border)] bg-[var(--color-card-slate)] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.11em] text-[#96A5BD]">Fastest Time</p>
            <p className="mt-1.5 font-tabular text-sm font-bold text-[#F8FAFC]">
              {caseStats.fastestMs !== null
                ? `${(caseStats.fastestMs / 1000).toFixed(2)}s`
                : '—'}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--color-card-slate-border)] bg-[var(--color-card-slate)] p-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.11em] text-[#96A5BD]">Training (FSRS)</p>
            <p className="mt-1.5 text-sm font-bold text-[#F8FAFC] truncate">{formatDueBadge(srs)}</p>
          </div>
        </div>

        {/* Memorization Donut Ring (0–100) + Setup Box + Reset Progress */}
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--color-muted-foreground)]">
              Memorization (Độ ghi nhớ FSRS)
            </span>
            <button
              type="button"
              onClick={() => void onToggleStar(baseCase.id, safeDir)}
              className={`min-h-11 px-3 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                isStarred
                  ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-accent)]'
                  : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)]'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${isStarred ? 'fill-[var(--color-accent)]' : ''}`} />
              <span>{isStarred ? 'Đã gắn sao *' : 'Gắn sao *'}</span>
            </button>
          </div>

          <div className="flex justify-center py-1">
            <div className="relative h-24 w-24 flex items-center justify-center">
              <svg className="h-24 w-24 -rotate-90" viewBox="0 0 88 88" aria-hidden="true">
                <circle
                  cx="44"
                  cy="44"
                  r="36"
                  fill="none"
                  stroke="#1D2022"
                  strokeWidth="7"
                />
                <circle
                  cx="44"
                  cy="44"
                  r="36"
                  fill="none"
                  stroke={
                    memScore >= 70
                      ? '#42A88E'
                      : memScore >= 30
                        ? '#FA8C38'
                        : '#3A3D42'
                  }
                  strokeWidth="7"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                />
              </svg>
              <span className="absolute font-mono-tabular text-2xl font-semibold">
                {memScore}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] text-[var(--color-muted-foreground)]">
                Scramble thiết lập (độc lập, không lộ công thức)
              </p>
              {resolved.scrambles.length > 1 && (
                <div className="flex items-center gap-1" role="group" aria-label="Chọn scramble thiết lập">
                  {resolved.scrambles.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setActiveScrambleIdx(idx)}
                      className={`min-h-7 min-w-7 px-2 rounded-md font-mono-tabular text-[11px] font-semibold cursor-pointer transition-colors ${
                        activeScrambleIdx === idx
                          ? 'bg-[var(--color-accent)] text-[var(--color-on-accent)]'
                          : 'bg-[var(--color-surface)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                      }`}
                    >
                      #{idx + 1}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <p className="font-mono-tabular text-xs sm:text-sm font-medium leading-relaxed">
              {formatAlgString(
                resolved.scrambles[activeScrambleIdx] ?? resolved.setup,
                settings.wcaNotation,
              )}
            </p>
          </div>

          {srs && (
            <button
              type="button"
              onClick={() => void handleResetProgress()}
              className="min-h-11 px-1 text-xs font-medium text-[var(--color-destructive-text)] hover:underline cursor-pointer"
            >
              Đặt lại tiến độ học góc này
            </button>
          )}
        </div>

        {/* 4-Direction Blue Segmented Switcher (FR | FL | BL | BR or 0° | 90° | 180° | 270° — Img 32–33!) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--color-muted-foreground)]">
            <span>4 hướng áp dụng độc lập</span>
            <button
              type="button"
              onClick={() => void onStarAll4(baseCase)}
              className="min-h-11 px-2 text-xs text-[var(--color-accent)] hover:underline cursor-pointer"
            >
              Gắn sao (*) cả 4 hướng
            </button>
          </div>

          <div
            className="grid grid-cols-4 rounded-xl bg-[var(--color-surface)] p-1 border border-[var(--color-border)]"
            role="group"
            aria-label="Chuyển 4 hướng công thức"
          >
            {directions.map((dir) => {
              const dId = makeDirectionalId(baseCase.id, dir);
              const dStarred = prefsMap.get(dId)?.starred ?? false;
              const dHabit = srsMap.get(dId)?.habitFlagged ?? false;
              const active = dir === safeDir;
              return (
                <button
                  key={dir}
                  type="button"
                  onClick={() => onChangeDirection(dir)}
                  className={`min-h-11 rounded-lg font-mono-tabular text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--color-blue)] text-white'
                      : 'text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                  }`}
                >
                  <span>{baseCase.mode === 'angle' ? `${dir}°` : dir}</span>
                  {dStarred && (
                    <Star
                      className={`h-3 w-3 ${
                        active
                          ? 'fill-white text-white'
                          : 'fill-[var(--color-accent)] text-[var(--color-accent)]'
                      }`}
                    />
                  )}
                  {dHabit && (
                    <span className="h-2 w-2 rounded-full bg-[var(--color-destructive)]" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Algorithms Variant Cards (Blue Selected + Recommended + Skill-Level Popover — Img 21, 26–28) */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-lg font-semibold">Algorithms</h3>
            <button
              type="button"
              onClick={() => setAddingCustom((v) => !v)}
              className="min-h-11 px-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] text-xs inline-flex items-center gap-1 hover:border-[var(--color-accent)] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--color-accent)]" />
              <span>Thêm alg riêng</span>
            </button>
          </div>

          {addingCustom && (
            <form
              onSubmit={(e) => void handleSaveCustom(e)}
              className="rounded-2xl border border-[var(--color-accent)]/40 bg-[var(--color-surface)] p-3.5 space-y-2.5"
            >
              <input
                type="text"
                value={customInput}
                onChange={(e) => {
                  setCustomInput(e.target.value);
                  setCustomError(null);
                }}
                placeholder="Ví dụ: R U R' U' R' F R2 U' R' U' R U R' F'"
                className="w-full min-h-11 rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-background)] px-3 font-mono-tabular text-xs"
              />
              {customError && (
                <p className="text-[11px] text-[var(--color-destructive)]">{customError}</p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAddingCustom(false)}
                  className="min-h-11 px-3 rounded-lg text-xs text-[var(--color-muted-foreground)] cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="min-h-11 px-4 rounded-xl bg-[var(--color-accent)] text-[var(--color-on-accent)] text-xs font-semibold cursor-pointer"
                >
                  Lưu &amp; Chọn
                </button>
              </div>
            </form>
          )}

          <div className="space-y-2.5">
            {visibleVariants.map((variant, idx) => {
              const selected = variant.id === activeVariant.id;
              const isRecommended = idx === 0 && variant.usageSource !== 'custom';
              const popoverOpen = openSkillPopoverId === variant.id;
              return (
                <div key={variant.id}>
                  <div
                    className={`w-full rounded-2xl p-4 text-left transition-colors ${
                      selected
                        ? 'bg-[var(--color-blue)] text-white shadow-lg'
                        : 'border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-elevated)] text-[var(--color-foreground)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void onSelectVariant(baseCase.id, safeDir, variant.id)}
                      className="w-full min-h-11 flex items-start gap-3 text-left cursor-pointer"
                    >
                      <Star
                        className={`h-5 w-5 mt-0.5 shrink-0 ${
                          selected
                            ? 'fill-white text-white'
                            : 'text-[var(--color-muted-foreground)]'
                        }`}
                      />
                      <span className="font-mono-tabular text-sm sm:text-base font-medium leading-relaxed">
                        {formatAlgString(variant.triggers, settings.wcaNotation)}
                      </span>
                    </button>

                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      {isRecommended && (
                        <span className="rounded-full bg-[var(--color-optimal)] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                          Recommended
                        </span>
                      )}

                      {variant.skillUsage && (
                        <button
                          type="button"
                          onClick={() =>
                            setOpenSkillPopoverId(popoverOpen ? null : variant.id)
                          }
                          className="min-h-11 px-3 rounded-full bg-black/30 hover:bg-black/45 font-mono-tabular text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Info className="h-3.5 w-3.5" />
                          <span>{variant.skillUsage.overallPct}%</span>
                          <span className="text-[10px] opacity-85">
                            (sub7: {variant.skillUsage.sub7Pct}%)
                          </span>
                        </button>
                      )}

                      <span
                        className={`ml-auto font-mono-tabular text-[11px] ${
                          selected ? 'text-white/85' : 'text-[var(--color-muted-foreground)]'
                        }`}
                      >
                        {variant.stm} STM · {variant.qtm} QTM
                      </span>
                    </div>
                  </div>

                  {popoverOpen && variant.skillUsage && (
                    <SkillUsagePopover
                      usage={variant.skillUsage}
                      onClose={() => setOpenSkillPopoverId(null)}
                    />
                  )}
                </div>
              );
            })}

            {allVariants.length > 5 && (
              <button
                type="button"
                onClick={() => setShowAllVariants((v) => !v)}
                className="w-full min-h-11 rounded-xl text-xs font-medium text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {showAllVariants ? (
                  <>
                    <ChevronUp className="h-4 w-4" />
                    <span>Thu gọn</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-4 w-4" />
                    <span>Xem thêm {allVariants.length - 5} biến thể</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Per-Case Solve Times Multi-Line Chart & History Table (Img 22, 24, 29) */}
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 space-y-3">
          <h3 className="text-base font-semibold">Solve Times</h3>

          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-[var(--color-muted-foreground)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-6 rounded-xs bg-[#C5C8CB]" />
              <span>Total</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-6 rounded-xs bg-[#46DCB0]" />
              <span>Recognition</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-6 rounded-xs bg-[#FFB347]" />
              <span>Execution</span>
            </span>
          </div>

          {solveTimesChart ? (
            <svg
              viewBox={`0 0 ${solveTimesChart.W} ${solveTimesChart.H}`}
              className="w-full h-36"
              role="img"
              aria-label="Biểu đồ thời gian thực hiện case"
            >
              {[0, 0.5, 1].map((f, i) => {
                const y =
                  solveTimesChart.padT +
                  f * (solveTimesChart.H - solveTimesChart.padT - solveTimesChart.padB);
                const val = solveTimesChart.maxSec * (1 - f);
                return (
                  <g key={i}>
                    <line
                      x1={solveTimesChart.padL}
                      x2={solveTimesChart.W - solveTimesChart.padR}
                      y1={y}
                      y2={y}
                      stroke="rgba(148,163,184,0.14)"
                    />
                    <text
                      x={solveTimesChart.padL - 5}
                      y={y + 3}
                      textAnchor="end"
                      fill="#696C6F"
                      fontSize="9"
                      fontFamily="var(--font-mono)"
                    >
                      {val.toFixed(1)}
                    </text>
                  </g>
                );
              })}
              <path d={solveTimesChart.totalPath} fill="none" stroke="#C5C8CB" strokeWidth="1.6" />
              <path d={solveTimesChart.execPath} fill="none" stroke="#FFB347" strokeWidth="1.6" />
              <path d={solveTimesChart.recogPath} fill="none" stroke="#46DCB0" strokeWidth="1.6" />
            </svg>
          ) : (
            <p className="py-5 text-center text-xs text-[var(--color-muted-foreground)]">
              Chưa đủ dữ liệu — hãy drill hoặc gặp case này trong Playground để hiện biểu đồ.
            </p>
          )}

          {caseLogs.length > 0 && (
            <div className="pt-2 border-t border-[var(--color-border)]/70">
              <div className="grid grid-cols-4 pb-1.5 font-mono-tabular text-[10px] uppercase text-[var(--color-muted-foreground)]">
                <span>#</span>
                <span>TOTAL</span>
                <span>RECOG</span>
                <span className="text-right">EXEC</span>
              </div>
              <div className="divide-y divide-[var(--color-border)]/40 max-h-40 overflow-y-auto font-mono-tabular text-xs">
                {[...caseLogs]
                  .reverse()
                  .slice(0, 15)
                  .map((log, idx) => (
                    <div key={log.id ?? idx} className="grid grid-cols-4 py-1.5">
                      <span className="text-[var(--color-muted-foreground)]">
                        {caseLogs.length - idx}
                      </span>
                      <span className="font-semibold">
                        {((log.recogMs + log.execMs) / 1000).toFixed(2)}s
                      </span>
                      <span className="text-[var(--color-optimal)]">
                        {(log.recogMs / 1000).toFixed(2)}s
                      </span>
                      <span className="text-right text-[var(--color-accent)]">
                        {(log.execMs / 1000).toFixed(2)}s
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
