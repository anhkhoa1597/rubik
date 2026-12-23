import { useMemo, useState } from 'react';
import {
  Brain,
  ChevronDown,
  ChevronUp,
  FolderKanban,
  FolderPlus,
  Pencil,
  Play,
  Repeat,
  Shuffle,
  Star,
  Target,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  ALL_CFOP_SUBSETS,
  ANGLE_DIRECTIONS,
  SLOT_DIRECTIONS,
  type CfopSubset,
} from '../../modules/alg-catalog';
import {
  type TrainingMode,
  type TrainingQueueMode,
} from '../../modules/srs-training';
import { type TrainingDeckRecord } from '../../modules/storage-backup';
import { useAppStore } from '../../stores/useAppStore';
import { SmartSrsPanel } from './SmartSrsPanel';
import { TrainingDeckEditorModal } from './TrainingDeckEditorModal';
import {
  formatQueueModeLabel,
  toggleDirectionInList,
  toggleSubsetInList,
  useTrainingStore,
  type TrainingHubTab,
} from './useTrainingStore';

const ALL_SUBSETS_WITH_CUSTOM: readonly CfopSubset[] = [...ALL_CFOP_SUBSETS, 'CUSTOM'];

function queueModeHelper(queueMode: TrainingQueueMode): string {
  if (queueMode === 'random') {
    return 'Trộn ngẫu nhiên các công thức để luyện nhận diện và phản xạ.';
  }
  if (queueMode === 'loop') {
    return 'Chạy tuần tự từng công thức rồi quay lại vòng mới.';
  }
  return 'Cố định 1 công thức, lặp liên tục ghi thời gian từng lượt & TB cho tới khi bạn chọn đổi.';
}

export function DeckSelector() {
  const {
    loading,
    rescanningHistory,
    allCases,
    prefs,
    srsCards,
    trainingDecks,
    smartSrsReport,
    analyzedSolvesCount,
    activeHubTab,
    filter,
    mode,
    queueMode,
    drillCount,
    strictAlgMode,
    setActiveHubTab,
    rescanSolveHistory,
    snoozeSrsCase,
    practiceSmartSrsCase,
    startSmartSrsSubset,
    setFilter,
    setMode,
    setQueueMode,
    setStrictAlgMode,
    saveCustomDeck,
    deleteCustomDeck,
    startCustomDeck,
    startSession,
  } = useTrainingStore();

  const showToast = useAppStore((s) => s.showToast);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDeck, setEditingDeck] = useState<TrainingDeckRecord | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showDirectionFilter, setShowDirectionFilter] = useState(
    () => (filter.directions?.length ?? 0) > 0,
  );

  const caseById = useMemo(() => new Map(allCases.map((c) => [c.id, c])), [allCases]);

  const now = Date.now();
  const dueCount =
    smartSrsReport?.recommendations.length ??
    srsCards.filter((c) => c.habitFlagged || c.dueAt <= now).length;
  const starredCount = prefs.filter((p) => p.starred).length;

  const hasSlotSubset =
    !filter.subsets ||
    filter.subsets.length === 0 ||
    filter.subsets.some((s) => s === 'F2L' || s === 'AF2L' || s === 'CUSTOM');
  const hasAngleSubset =
    !filter.subsets ||
    filter.subsets.length === 0 ||
    filter.subsets.some((s) => s !== 'F2L' && s !== 'AF2L');

  const openCreateDeck = () => {
    setEditingDeck(null);
    setEditorOpen(true);
  };

  const openEditDeck = (deck: TrainingDeckRecord) => {
    setEditingDeck(deck);
    setEditorOpen(true);
  };

  const handleSaveCustomDeck = async (record: TrainingDeckRecord, startImmediately: boolean) => {
    const saved = await saveCustomDeck(record);
    showToast(`Đã lưu phiên "${saved.name}" (${saved.directionalIds.length} công thức)`, 'info');
    if (startImmediately) {
      await startCustomDeck(saved.id);
    }
  };

  const handleSaveSmartSrsAsDeck = async (
    directionalIds: readonly string[],
    defaultName: string,
  ) => {
    if (directionalIds.length === 0) return;
    const nowTs = Date.now();
    const record: TrainingDeckRecord = {
      id: `tdeck-srs-${nowTs}-${Math.random().toString(36).slice(2, 6)}`,
      name: defaultName,
      directionalIds: [...directionalIds],
      queueMode,
      drillCount,
      trainingMode: mode,
      createdAt: nowTs,
      updatedAt: nowTs,
    };
    const saved = await saveCustomDeck(record);
    showToast(
      `Đã lưu "${saved.name}" (${saved.directionalIds.length} công thức) vào Phiên của tôi`,
      'optimal',
    );
  };

  const handleDeleteCustomDeck = async (deck: TrainingDeckRecord) => {
    if (confirmDeleteId !== deck.id) {
      setConfirmDeleteId(deck.id);
      return;
    }
    await deleteCustomDeck(deck.id);
    setConfirmDeleteId(null);
    showToast(`Đã xóa phiên "${deck.name}"`, 'info');
  };

  const summarizeDeckSubsets = (directionalIds: readonly string[]): string => {
    const subsets = new Set<string>();
    for (const dId of directionalIds) {
      const idx = dId.lastIndexOf('::');
      const caseId = idx > 0 ? dId.slice(0, idx) : dId;
      const found = caseById.get(caseId);
      if (found) subsets.add(found.subset);
    }
    const list = Array.from(subsets);
    if (list.length === 0) return 'CFOP';
    return list.length <= 3 ? list.join(' · ') : `${list.slice(0, 3).join(' · ')} +${list.length - 3}`;
  };

  const hubTabs: readonly {
    id: TrainingHubTab;
    label: string;
    icon: typeof Brain;
    count?: number;
  }[] = [
    { id: 'srs', label: 'Cần ôn SRS', icon: Brain, count: dueCount },
    { id: 'decks', label: 'Phiên của tôi', icon: FolderKanban, count: trainingDecks.length },
    { id: 'quick', label: 'Tập nhanh', icon: Zap },
  ];

  const selectedDirCount = filter.directions?.length ?? 0;

  return (
    <div className="w-full max-w-[960px] mx-auto px-4 sm:px-6 py-5 sm:py-8 flex flex-col gap-5">
      {/* Clean Single Header + Acubemy-grade 3-Tab Segmented Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-2xl sm:text-[32px] font-bold tracking-tight text-[#F8FAFC] leading-none">
          Training
        </h1>

        <div
          role="tablist"
          aria-label="Luồng luyện tập"
          className="grid grid-cols-3 rounded-full border border-[var(--color-card-slate-border)] bg-[var(--color-card-slate)] p-1 gap-1 sm:w-auto shadow-[var(--shadow-card)]"
        >
          {hubTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeHubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`training-tab-${tab.id}`}
                onClick={() => setActiveHubTab(tab.id)}
                className={`min-h-10 px-2.5 sm:px-4 rounded-full text-xs sm:text-[13px] font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-all ${
                  active
                    ? 'bg-[var(--color-surface-elevated)] border border-white/[0.1] text-[#F8FAFC] font-semibold shadow-xs'
                    : 'border border-transparent text-[#96A5BD] hover:text-[#F8FAFC]'
                }`}
              >
                <Icon
                  className={`hidden sm:inline h-3.5 w-3.5 shrink-0 ${
                    active ? 'text-[var(--color-accent)]' : 'text-[#96A5BD]'
                  }`}
                  aria-hidden="true"
                />
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && tab.count > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-tabular text-[10.5px] font-bold leading-none ${
                      active
                        ? 'bg-[var(--color-accent)] text-[var(--color-on-accent)]'
                        : 'bg-[var(--color-background)] text-[#96A5BD]'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: CẦN ÔN SRS (Smart SRS + Habit Drift unified) */}
      {activeHubTab === 'srs' &&
        (smartSrsReport ? (
          <SmartSrsPanel
            report={smartSrsReport}
            analyzedSolvesCount={analyzedSolvesCount}
            allCases={allCases}
            rescanning={rescanningHistory}
            queueMode={queueMode}
            mode={mode}
            strictAlgMode={strictAlgMode}
            onSetQueueMode={setQueueMode}
            onSetMode={setMode}
            onSetStrictAlgMode={setStrictAlgMode}
            onRescan={rescanSolveHistory}
            onSnooze={snoozeSrsCase}
            onPracticeSingle={practiceSmartSrsCase}
            onPracticeList={startSmartSrsSubset}
            onSaveAsCustomDeck={handleSaveSmartSrsAsDeck}
          />
        ) : (
          <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-center text-xs text-[var(--color-muted-foreground)]">
            Đang tải dữ liệu ôn tập SRS...
          </div>
        ))}

      {/* TAB 2: PHIÊN CỦA TÔI (Custom Decks + Starred *) */}
      {activeHubTab === 'decks' && (
        <section
          data-testid="training-decks-panel"
          aria-label="Phiên tập của tôi"
          className="space-y-4"
        >
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-[var(--color-muted-foreground)]">
              Gom riêng các bộ công thức bạn đang học (F2L, OLL, PLL, ZBLL...) để luyện dài hạn.
            </p>
            <button
              type="button"
              onClick={openCreateDeck}
              className="min-h-11 px-4 rounded-xl bg-[var(--color-accent)] text-[var(--color-on-accent)] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 hover:brightness-110 transition-all whitespace-nowrap cursor-pointer shrink-0"
            >
              <FolderPlus className="h-4 w-4" />
              <span>Tạo phiên tập mới</span>
            </button>
          </div>

          {/* Pinned Starred (*) Quick Row when user has starred cases */}
          {starredCount > 0 && (
            <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5 sm:px-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="h-10 w-10 rounded-xl bg-[var(--color-accent)]/12 border border-[var(--color-accent)]/30 inline-flex items-center justify-center shrink-0">
                  <Star className="h-4 w-4 fill-[var(--color-accent)] text-[var(--color-accent)]" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--color-foreground)]">
                    Đã gắn sao (*)
                  </p>
                  <p className="font-mono-tabular text-xs text-[var(--color-muted-foreground)]">
                    {starredCount} công thức bạn đã đánh dấu
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={() => void startSession({ source: 'starred', subsets: [], directions: [] })}
                className="min-h-10 px-3.5 rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-background)] hover:border-[var(--color-accent)] hover:text-[var(--color-accent)] text-xs font-semibold text-[var(--color-foreground)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <Play className="h-3.5 w-3.5 text-[var(--color-accent)]" />
                <span>Luyện ({formatQueueModeLabel(queueMode)})</span>
              </button>
            </div>
          )}

          {trainingDecks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--color-border-strong)] bg-[var(--color-surface)]/60 p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-[var(--color-foreground)]">
                Chưa có phiên tập riêng nào
              </p>
              <p className="text-xs text-[var(--color-muted-foreground)] max-w-md mx-auto leading-relaxed">
                Bấm <strong>Tạo phiên tập mới</strong> ở góc trên để chọn đúng các công thức và hướng bạn muốn học, lưu lại rồi chạy Ngẫu nhiên, Lặp vòng hoặc Drill.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {trainingDecks.map((deck) => {
                const ModeIcon =
                  deck.queueMode === 'random'
                    ? Shuffle
                    : deck.queueMode === 'loop'
                      ? Repeat
                      : Target;
                const isConfirmingDelete = confirmDeleteId === deck.id;
                return (
                  <div
                    key={deck.id}
                    data-testid={`custom-training-deck-${deck.id}`}
                    className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 flex flex-col justify-between gap-3.5 hover:border-[var(--color-border-strong)] transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-[var(--color-foreground)] truncate">
                          {deck.name}
                        </h3>
                        <p className="mt-1 text-xs font-mono-tabular text-[var(--color-muted-foreground)]">
                          {deck.directionalIds.length} công thức · {summarizeDeckSubsets(deck.directionalIds)}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border-strong)] bg-[var(--color-background)] px-2.5 py-1 font-mono-tabular text-[11px] font-medium text-[var(--color-accent)] whitespace-nowrap shrink-0">
                        <ModeIcon className="h-3 w-3" />
                        <span>{formatQueueModeLabel(deck.queueMode)}</span>
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void startCustomDeck(deck.id)}
                        className="flex-1 min-h-10 px-3 rounded-xl border border-[var(--color-accent)]/50 bg-[var(--color-accent)]/12 hover:bg-[var(--color-accent)] hover:text-[var(--color-on-accent)] text-xs font-semibold text-[var(--color-accent)] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>Vào tập</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditDeck(deck)}
                        aria-label={`Sửa phiên ${deck.name}`}
                        title="Sửa công thức"
                        className="min-h-10 min-w-10 px-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] hover:border-[var(--color-border-strong)] text-xs text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] inline-flex items-center justify-center cursor-pointer transition-colors"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCustomDeck(deck)}
                        onBlur={() => {
                          if (isConfirmingDelete) setConfirmDeleteId(null);
                        }}
                        aria-label={`Xóa phiên ${deck.name}`}
                        title="Xóa phiên"
                        className={`min-h-10 min-w-10 px-2.5 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                          isConfirmingDelete
                            ? 'border-[var(--color-destructive)] bg-[var(--color-destructive)]/20 text-[var(--color-destructive-text)]'
                            : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)] hover:text-[var(--color-destructive-text)] hover:border-[var(--color-destructive)]/50'
                        }`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {isConfirmingDelete && <span>Xóa?</span>}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: TẬP NHANH (Clean 1-Card Free Practice Builder) */}
      {activeHubTab === 'quick' && (
        <section
          data-testid="training-quick-panel"
          aria-label="Tập nhanh theo bộ CFOP"
          className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-5 space-y-5"
        >
          {/* Step 1: CFOP Subsets */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-[var(--color-muted-foreground)]">
              1. Chọn bộ CFOP
            </span>
            <div className="flex flex-wrap gap-1.5">
              {ALL_SUBSETS_WITH_CUSTOM.map((subset) => {
                const selected = filter.subsets?.includes(subset) ?? false;
                return (
                  <button
                    key={subset}
                    type="button"
                    onClick={() =>
                      setFilter({
                        source: 'subset',
                        subsets: toggleSubsetInList(filter.subsets, subset),
                      })
                    }
                    className={`min-h-10 min-w-11 px-3 rounded-xl font-mono-tabular text-xs border transition-colors cursor-pointer ${
                      selected
                        ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-accent)] font-semibold'
                        : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                    }`}
                  >
                    {subset}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Optional 4-Direction Filter (Collapsed by default!) */}
          <div className="space-y-2 pt-3 border-t border-[var(--color-border)]/70">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--color-muted-foreground)]">
                2. Hướng công thức:{' '}
                <strong className="text-[var(--color-foreground)] font-mono-tabular">
                  {selectedDirCount === 0
                    ? 'Đủ cả 4 hướng'
                    : filter.directions?.join(', ')}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => setShowDirectionFilter((v) => !v)}
                className="min-h-9 px-2.5 rounded-lg text-xs text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] hover:bg-[var(--color-background)] inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <span>{showDirectionFilter ? 'Thu gọn' : 'Lọc hướng riêng'}</span>
                {showDirectionFilter ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            </div>

            {showDirectionFilter && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {hasSlotSubset &&
                  SLOT_DIRECTIONS.map((dir) => {
                    const selected = filter.directions?.includes(dir) ?? false;
                    return (
                      <button
                        key={dir}
                        type="button"
                        onClick={() =>
                          setFilter({ directions: toggleDirectionInList(filter.directions, dir) })
                        }
                        className={`min-h-10 min-w-11 px-2.5 rounded-xl font-mono-tabular text-xs border cursor-pointer transition-colors ${
                          selected
                            ? 'border-[var(--color-optimal)] bg-[var(--color-optimal)]/15 text-[var(--color-optimal)] font-semibold'
                            : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)]'
                        }`}
                      >
                        {dir}
                      </button>
                    );
                  })}

                {hasAngleSubset &&
                  ANGLE_DIRECTIONS.map((dir) => {
                    const selected = filter.directions?.includes(dir) ?? false;
                    return (
                      <button
                        key={dir}
                        type="button"
                        onClick={() =>
                          setFilter({ directions: toggleDirectionInList(filter.directions, dir) })
                        }
                        className={`min-h-10 min-w-11 px-2.5 rounded-xl font-mono-tabular text-xs border cursor-pointer transition-colors ${
                          selected
                            ? 'border-[var(--color-ble)] bg-[var(--color-ble)]/15 text-[var(--color-ble)] font-semibold'
                            : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)]'
                        }`}
                      >
                        {dir}°
                      </button>
                    );
                  })}
              </div>
            )}
          </div>

          {/* Step 3: Compact Playback Mode + Learning Mode */}
          <div className="space-y-3 pt-3 border-t border-[var(--color-border)]/70">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-[var(--color-muted-foreground)]">
                  3. Kiểu chạy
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
                      onClick={() => setQueueMode(id)}
                      className={`min-h-10 px-2 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                        queueMode === id
                          ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-accent)] font-semibold'
                          : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-[var(--color-muted-foreground)]">
                  Gợi ý công thức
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
                      onClick={() => setMode(m as TrainingMode)}
                      className={`min-h-10 px-2 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                        mode === m
                          ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-accent)] font-semibold'
                          : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <p className="text-[11px] text-[var(--color-muted-foreground)]">
              {queueModeHelper(queueMode)}
            </p>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--color-foreground)]">
                  Chế độ Strict Alg
                </p>
                <p className="text-[11px] text-[var(--color-muted-foreground)]">
                  Bắt buộc đúng công thức đã lưu để bỏ quán tính cũ
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-label="Bật hoặc tắt chế độ Strict Alg"
                aria-checked={strictAlgMode}
                onClick={() => setStrictAlgMode(!strictAlgMode)}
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

          {/* Single Primary CTA */}
          <button
            type="button"
            disabled={loading}
            onClick={() => void startSession({ source: 'subset' })}
            className="w-full min-h-12 rounded-xl bg-[var(--color-accent)] text-[var(--color-on-accent)] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:brightness-110 transition-all cursor-pointer disabled:opacity-50"
          >
            <Play className="h-4 w-4" />
            <span>
              {loading
                ? 'Đang nạp bộ công thức...'
                : `Bắt đầu tập (${formatQueueModeLabel(queueMode)})`}
            </span>
          </button>
        </section>
      )}

      <TrainingDeckEditorModal
        open={editorOpen}
        initialDeck={editingDeck}
        allCases={allCases}
        prefs={prefs}
        defaultQueueMode={queueMode}
        defaultDrillCount={drillCount}
        defaultTrainingMode={mode}
        onClose={() => setEditorOpen(false)}
        onSave={handleSaveCustomDeck}
      />
    </div>
  );
}
